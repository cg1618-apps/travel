"""The rules about a trip's contents: what a copy carries, when a trip is
ready, and what changing its shape does. The days of a 多日 trip are
`trip_days`.

Nothing here raises `HTTPException`. The router decides what a refusal looks
like over HTTP; these functions only answer questions and perform changes.
"""

from datetime import date, datetime, time, timedelta

from sqlalchemy.orm import Session

from app.constants import TAIPEI, EntryType, Leg, TicketStatus, TripShape
from app.models import Trip, TripDay, TripLeg, TripLegLink, TripLink
from app.models.link import link_rows
from app.services.domain.leg_types import unticked_labels
from app.services.domain.trip_days import become_multi_day, entry_day, joined


def earliest_departure(trip: Trip) -> datetime | None:
    """The earliest entry departure, or None when no entry has one."""
    times = [leg.departs_at for leg in trip.legs if leg.departs_at is not None]
    return min(times) if times else None


def trip_start(trip: Trip) -> datetime | None:
    """When the trip starts: Taipei 00:00 of Day 1 on a multi-day trip, else its
    earliest departure."""
    if trip.shape == TripShape.MULTI_DAY:
        return datetime.combine(trip.start_date, time(), tzinfo=TAIPEI)
    return earliest_departure(trip)


def start_day(trip: Trip) -> date | None:
    """The calendar day of `trip_start`, where the trip starts."""
    if trip.shape == TripShape.MULTI_DAY:
        return trip.start_date
    first = min(
        (leg for leg in trip.legs if leg.departs_at is not None),
        key=lambda leg: leg.departs_at,
        default=None,
    )
    return None if first is None else entry_day(first)


# --- readiness ------------------------------------------------------------------


def not_ready_reasons(trip: Trip) -> list[str]:
    """What keeps the trip from 已準備完成, in English; empty when it is ready.

    Ready is: tickets bought or not needed, and every label each entry shows
    ticked. A label an entry's type lacks, or whose switch is off, does not
    count; nor does the booking code, which is a field and not a label.
    """
    reasons = []
    if trip.ticket_status == TicketStatus.NOT_BOUGHT:
        reasons.append("tickets not bought")
    unticked = sum(1 for leg in trip.legs if unticked_labels(leg))
    if unticked:
        reasons.append(
            f"{unticked} {'entry has' if unticked == 1 else 'entries have'} unticked labels"
        )
    return reasons


def is_ready(trip: Trip) -> bool:
    return not not_ready_reasons(trip)


def not_ready_message(trip: Trip) -> str:
    return f"The trip is not ready: {'; '.join(not_ready_reasons(trip))}."


def settle_done(db: Session, trip: Trip) -> None:
    """Clear `done` on a trip that is no longer ready.

    Called after every write that can make a trip less ready - a leg created
    or changed, `ticket_status` moved - in the same transaction, so a done
    trip is never stored not ready. Never sets `done`: that is the owner's.
    """
    db.flush()
    db.refresh(trip, ["legs"])
    if trip.done and not is_ready(trip):
        trip.done = False


# --- backups --------------------------------------------------------------------

#: What belongs to the place in the trip rather than to the option in it. Named
#: this way round so a column added later swaps by default: an option that left
#: part of itself behind would read as a booking that is simply wrong.
_STAYS_WITH_THE_ROW = frozenset(
    {
        "id", "trip_id", "backup_of_id", "attached_to_id", "section", "day_id", "position", "packing_list_id",
        "created_at", "updated_at",
    }
)


def _link_values(links) -> list[dict]:
    return [{"url": link.url, "title": link.title} for link in links]


def promote_backup(backup: TripLeg, entry: TripLeg) -> None:
    """Make `backup`'s option the main one, and `entry`'s option its backup.

    The two rows swap contents rather than `backup_of_id`, so an entry keeps
    the id lower than its backups' that a restore relies on - see
    docs/notes/decisions/2026-11-05-promote-swaps-contents.md. The section or day and
    the packing list stay with the entry, because both describe the journey being
    made rather than one way of making it.
    """
    for column in TripLeg.__table__.columns:
        if column.name not in _STAYS_WITH_THE_ROW:
            held = getattr(entry, column.name)
            setattr(entry, column.name, getattr(backup, column.name))
            setattr(backup, column.name, held)
    held = _link_values(entry.links)
    entry.links = link_rows(TripLegLink, _link_values(backup.links))
    backup.links = link_rows(TripLegLink, held)


# --- the shape ------------------------------------------------------------------


class ShapeUnconfirmed(ValueError):
    """The new shape has nowhere for something the trip holds, and nobody has
    agreed to delete it. The message is the 409's."""


def section_in(shape: TripShape, section: str | None) -> str | None:
    """The section an entry of a trip this shape is stored in: null on any trip
    but a round one whatever was sent, 去程 on a round trip unless 回程 was sent."""
    if shape != TripShape.ROUND_TRIP:
        return None
    return section or Leg.OUTBOUND


def _filled(*texts: str | None) -> bool:
    return any(text and text.strip() for text in texts)


def _counted(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def shape_losses(trip: Trip, shape: TripShape) -> list[str]:
    """What the trip would lose by becoming `shape`; empty when nothing.

    Transport is never lost: every shape has room for it. Only 多日 has spots,
    meals and sleeps, and 單程 has no parts to carry a title or a remark.
    """
    losses = []
    if trip.shape == TripShape.MULTI_DAY:
        # A meal attached to a transport stays with it; one attached to a spot or
        # a sleep goes with that.
        places = sum(
            1 + len(leg.meals) for leg in trip.legs if leg.entry_type != EntryType.TRANSPORT
        )
        if places:
            losses.append(_counted(places, "spot, meal or sleep", "spots, meals or sleeps"))
        parts, one, many = [(d.title, d.notes) for d in trip.days], "day's", "days'"
    else:
        parts = [(trip.outbound_title, trip.outbound_notes), (trip.return_title, trip.return_notes)]
        one, many = "section's", "sections'"
    written = sum(1 for texts in parts if _filled(*texts))
    # A one-way trip has no parts of its own, so has none to lose.
    if shape == TripShape.ONE_WAY and written:
        losses.append(f"{_counted(written, one, many)} title or remark")
    return losses


def apply_shape(
    db: Session, trip: Trip, shape: TripShape, start_date: date | None, *, confirmed: bool
) -> None:
    """Turn the trip into 單程, 來回 or 多日, moving its entries to match.

    Raises ShapeUnconfirmed when something would be deleted and `confirmed` is
    false, and DayRefused when the days cannot be made; checks before it
    writes. `start_date` is what 多日 starts on when no entry has a time.
    """
    if shape == trip.shape:
        return
    losses = shape_losses(trip, shape)
    if losses and not confirmed:
        raise ShapeUnconfirmed(
            f"Making the trip {shape.replace('_', '-')} would delete {' and '.join(losses)}. "
            "Confirm to go ahead."
        )
    if shape == TripShape.MULTI_DAY:
        become_multi_day(db, trip, start_date)
        return
    if trip.shape == TripShape.MULTI_DAY:
        _leave_days(db, trip, shape)
    else:
        for leg in trip.legs:
            leg.section = section_in(shape, None)
    if shape == TripShape.ONE_WAY:
        trip.outbound_title = trip.outbound_notes = trip.return_title = trip.return_notes = None
    trip.shape = shape


def _leave_days(db: Session, trip: Trip, shape: TripShape) -> None:
    """Drop the days, and the spots, meals and sleeps only they can hold.

    On a round trip Day 1 becomes 去程 and every later day 回程, their titles
    and remarks joined.
    """
    first, *later = trip.days
    trip.outbound_title, trip.outbound_notes = first.title, first.notes
    trip.return_title = joined((day.title for day in later), " / ")
    trip.return_notes = joined((day.notes for day in later), "\n")
    for leg in list(trip.legs):
        if leg.entry_type != EntryType.TRANSPORT:
            db.delete(leg)
            continue
        leg.section = section_in(shape, Leg.OUTBOUND if leg.day_id == first.id else Leg.RETURN)
        leg.day_id, leg.position = None, None
    # The entries let go of their days before the days are deleted: the
    # foreign key cascades.
    db.flush()
    trip.days = []
    trip.start_date = None


# --- copying --------------------------------------------------------------------


def needs_start_date(source: Trip) -> bool:
    """A copy moves the entries by whole days, which only means something
    when some entry has a departure to move from, or the trip has days."""
    return trip_start(source) is not None


def copy_legs(db: Session, source: Trip, target: Trip, start_date: date | None) -> list[dict]:
    """Copy `source`'s links, days and legs onto `target`: definition carries, state resets.

    Every timed leg moves by the whole days between `start_date` and the
    calendar day the source starts on, so clock times
    and the gaps between legs survive. A UTC offset is fixed, so a
    whole-day shift never moves a clock time. With no start
    there is nothing to anchor a shift, and the times are copied unmoved.

    Carried: the journey, its links, its type, direction, ride type, label switches,
    section or day, place in the day, and backups and attached meals, which copy the same way and
    move by the same days.
    Reset: booking state, the booking code, the seat and the room number, which belong to one
    booking. The packing-list link cannot carry - a list is linked from at most
    one leg - so it resets too, and the legs that had one are returned for the
    caller to report.
    """
    target.links = link_rows(TripLink, _link_values(source.links))
    day_ids: dict[int | None, int | None] = {None: None}
    if source.days:
        copies = [TripDay(position=d.position, title=d.title, notes=d.notes) for d in source.days]
        target.days = copies
        db.flush()
        day_ids |= {old.id: new.id for old, new in zip(source.days, copies, strict=True)}
    first = start_day(source)
    shift = timedelta(0)
    if first is not None and start_date is not None:
        shift = timedelta(days=(start_date - first).days)

    def moved(value: datetime | None) -> datetime | None:
        return None if value is None else value + shift

    def copied(leg: TripLeg) -> TripLeg:
        return TripLeg(
            trip_id=target.id,
            # Carried: the journey and how it is shown.
            entry_type=leg.entry_type,
            from_place=leg.from_place,
            to_place=leg.to_place,
            place=leg.place,
            location=leg.location,
            meal_type=leg.meal_type,
            content=leg.content,
            companions=leg.companions,
            room_type=leg.room_type,
            day_id=day_ids[leg.day_id],
            position=leg.position,
            departs_at=moved(leg.departs_at),
            arrives_at=moved(leg.arrives_at),
            departs_utc_offset=leg.departs_utc_offset,
            arrives_utc_offset=leg.arrives_utc_offset,
            flexible_time=leg.flexible_time,
            transport_type=leg.transport_type,
            direction=leg.direction,
            ride_type=leg.ride_type,
            section=leg.section,
            has_booked=leg.has_booked,
            has_paid=leg.has_paid,
            has_collected=leg.has_collected,
            has_booking_code=leg.has_booking_code,
            service=leg.service,
            service_number=leg.service_number,
            price=leg.price,
            ticket_type=leg.ticket_type,
            notes=leg.notes,
            links=link_rows(TripLegLink, _link_values(leg.links)),
            # Reset: what was true of the old booking.
            booked=False,
            paid=False,
            collected=False,
            booking_code=None,
            seat=None,
            room_number=None,
            packing_list_id=None,
            backups=[copied(backup) for backup in leg.backups],
            meals=[copied(meal) for meal in leg.meals],
        )

    unlinked = []
    db.add_all([copied(leg) for leg in source.legs])
    for leg in (row for entry in source.legs for row in (entry, *entry.meals)):
        if leg.packing_list is not None:
            unlinked.append(
                {
                    "from_place": leg.from_place,
                    "to_place": leg.to_place,
                    "place": leg.place,
                    "packing_list_name": leg.packing_list.name,
                }
            )
    return unlinked
