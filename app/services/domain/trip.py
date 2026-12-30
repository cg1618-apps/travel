"""The rules about a trip's contents: what a copy carries, when a trip is
ready, and what changing its shape does. The days of a 多日 trip are
`trip_days`.

Nothing here raises `HTTPException`. The router decides what a refusal looks
like over HTTP; these functions only answer questions and perform changes.
"""

from collections.abc import Mapping
from datetime import date, datetime, time, timedelta

from sqlalchemy.orm import Session

from app.constants import TAIPEI, Leg, TicketStatus, TripShape
from app.models import Trip, TripDay, TripLeg
from app.services.domain.leg_types import unticked_labels
from app.services.domain.trip_days import become_multi_day, leave_multi_day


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
        "id", "trip_id", "backup_of_id", "section", "day_id", "position", "packing_list_id",
        "created_at", "updated_at",
    }
)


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


# --- the shape ------------------------------------------------------------------


class ShapeRefused(ValueError):
    """Changing the shape would hide something. The message is the 422's."""


def section_for(trip: Trip, section: str | None) -> str | None:
    """The section an entry of this trip is stored in: null on any trip
    but a round one whatever was sent, 去程 on a round trip unless 回程 was sent."""
    if trip.shape != TripShape.ROUND_TRIP:
        return None
    return section or Leg.OUTBOUND


def _filled(value: str | None) -> bool:
    return bool(value and value.strip())


def apply_shape(db: Session, trip: Trip, shape: TripShape, texts: Mapping[str, str | None],
                start_date: date | None) -> None:
    """Turn the trip into 單程, 來回 or 多日, moving its entries to match.

    `texts` are the sections' titles and remarks as the same request leaves
    them, so a body that clears them and changes the shape in one go is
    allowed. Refuses (ShapeRefused, DayRefused) while something would be lost
    or hidden; checks before it writes. `start_date` is what 多日 starts on when
    no entry has a time.
    """
    if shape == trip.shape:
        return
    if trip.shape == TripShape.MULTI_DAY:
        leave_multi_day(db, trip, shape)
        return
    if trip.shape == TripShape.ROUND_TRIP:
        _check_leaving_sections(trip, shape, texts)
    if shape == TripShape.MULTI_DAY:
        become_multi_day(db, trip, start_date)
        return
    for leg in trip.legs:
        leg.section = Leg.OUTBOUND if shape == TripShape.ROUND_TRIP else None
    trip.shape = shape


def _check_leaving_sections(trip: Trip, shape: TripShape, texts: Mapping[str, str | None]) -> None:
    """One-way hides 回程; multi-day hides both sections' titles and remarks,
    but takes the entries of both."""
    blocking = []
    if shape == TripShape.ONE_WAY:
        in_return = sum(1 for leg in trip.legs if leg.section == Leg.RETURN)
        if in_return:
            blocking.append(
                f"{in_return} {'entry is' if in_return == 1 else 'entries are'} in the return"
            )
    elif _filled(texts["outbound_title"]) or _filled(texts["outbound_notes"]):
        blocking.append("the outbound has a title or remark")
    if _filled(texts["return_title"]) or _filled(texts["return_notes"]):
        blocking.append("the return has a title or remark")
    if blocking:
        raise ShapeRefused(
            f"Cannot make the trip {shape.replace('_', '-')}: {'; '.join(blocking)}. Move or delete them first."
        )


# --- copying --------------------------------------------------------------------


def needs_start_date(source: Trip) -> bool:
    """A copy moves the entries by whole days, which only means something
    when some entry has a departure to move from, or the trip has days."""
    return trip_start(source) is not None


def copy_legs(db: Session, source: Trip, target: Trip, start_date: date | None) -> list[dict]:
    """Copy `source`'s days and legs onto `target`: definition carries, state resets.

    Every timed leg moves by the whole days between `start_date` and the
    Taipei calendar day the source starts on, so clock times
    and the gaps between legs survive. Taiwan keeps no daylight saving, so a
    whole-day shift never moves a clock time. With no start
    there is nothing to anchor a shift, and the times are copied unmoved.

    Carried: the journey, its type, direction, ride type, label switches,
    section or day, place in the day, and backups, which copy the same way and move by the same days.
    Reset: booking state, the booking code, the seat and the room number, which belong to one
    booking. The packing-list link cannot carry - a list is linked from at most
    one leg - so it resets too, and the legs that had one are returned for the
    caller to report.
    """
    day_ids: dict[int | None, int | None] = {None: None}
    if source.days:
        copies = [TripDay(position=d.position, title=d.title, notes=d.notes) for d in source.days]
        target.days = copies
        db.flush()
        day_ids |= {old.id: new.id for old, new in zip(source.days, copies, strict=True)}
    first = trip_start(source)
    shift = timedelta(0)
    if first is not None and start_date is not None:
        shift = timedelta(days=(start_date - first.astimezone(TAIPEI).date()).days)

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
            companions=leg.companions,
            room_type=leg.room_type,
            day_id=day_ids[leg.day_id],
            position=leg.position,
            departs_at=moved(leg.departs_at),
            arrives_at=moved(leg.arrives_at),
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
            # Reset: what was true of the old booking.
            booked=False,
            paid=False,
            collected=False,
            booking_code=None,
            seat=None,
            room_number=None,
            packing_list_id=None,
            backups=[copied(backup) for backup in leg.backups],
        )

    unlinked = []
    for leg in source.legs:
        db.add(copied(leg))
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
