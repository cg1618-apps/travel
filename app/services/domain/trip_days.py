"""The days of a 多日 trip: the order inside one, and what moves with a date.

Two rules hold everywhere. **Timed entries of a day read in time order**, and
an untimed one sits wherever it was put. **A day's date is its trip's
`start_date` plus its position**, so whatever changes either moves the times of
the entries on it by the same number of days, backups included.

Nothing here raises `HTTPException`; `DayRefused` carries the 422's message.
"""

from collections.abc import Sequence
from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

from app.constants import TAIPEI, EntryType, Leg, TripShape
from app.models import Trip, TripDay, TripLeg

MAX_DAYS = 60


class DayRefused(ValueError):
    """The change cannot be made to this trip's days."""


def taipei_day(value: datetime) -> date:
    return value.astimezone(TAIPEI).date()


# --- order in a day ---------------------------------------------------------------


def entry_time(entry) -> datetime | None:
    """What an entry is ordered by: its start, else its end."""
    return entry.departs_at or entry.arrives_at


def in_time_order(entries: Sequence) -> bool:
    times = [time for time in map(entry_time, entries) if time is not None]
    return all(a <= b for a, b in zip(times, times[1:], strict=False))


def placed(others: Sequence, entry, index: int | None = None) -> list:
    """`others` with `entry` put in: at `index` (the end when None) when that
    reads in time order, else directly before the first later timed entry, or
    at the end when there is none. So an untimed entry stays with whatever it
    follows."""
    others = list(others)
    at = len(others) if index is None else index
    wanted = [*others[:at], entry, *others[at:]]
    if in_time_order(wanted):
        return wanted
    time = entry_time(entry)
    for i, other in enumerate(others):
        if time is not None and entry_time(other) is not None and entry_time(other) > time:
            return [*others[:i], entry, *others[i:]]
    return [*others, entry]


def entries_of(trip: Trip, day: TripDay, *, without: TripLeg | None = None) -> list[TripLeg]:
    entries = [leg for leg in trip.legs if leg.day_id == day.id and leg is not without]
    return sorted(entries, key=lambda leg: leg.position)


def put_in_day(trip: Trip, day: TripDay, entry: TripLeg, index: int | None = None) -> None:
    """Place `entry` on `day`, and renumber the day."""
    entry.day_id = day.id
    for position, leg in enumerate(placed(entries_of(trip, day, without=entry), entry, index)):
        leg.position = position


def time_refusal(day: TripDay, departs: datetime | None, arrives: datetime | None) -> str | None:
    """Why these times do not belong on `day`. An end may fall on a later day:
    a check-out, a night train."""
    if departs is not None and taipei_day(departs) != day.date:
        return f"departs_at must be on {day.date.isoformat()}, the day the entry is on."
    if arrives is not None and taipei_day(arrives) < day.date:
        return f"arrives_at must not be before {day.date.isoformat()}, the day the entry is on."
    return None


# --- dates ------------------------------------------------------------------------


def shift_entries(entries: Sequence[TripLeg], days: int) -> None:
    """Move the times of `entries` and their backups by whole days. Taiwan
    keeps no daylight saving, so clock times survive."""
    if days == 0:
        return
    for entry in entries:
        for leg in (entry, *entry.backups):
            if leg.departs_at is not None:
                leg.departs_at += timedelta(days=days)
            if leg.arrives_at is not None:
                leg.arrives_at += timedelta(days=days)


def move_start(trip: Trip, start_date: date) -> None:
    shift_entries(trip.legs, (start_date - trip.start_date).days)
    trip.start_date = start_date


def arrange_days(trip: Trip, days: Sequence[TripDay]) -> None:
    """Number `days` in this order, moving the entries of each with its date."""
    for position, day in enumerate(days):
        if day.position is not None and day.id is not None:
            shift_entries(entries_of(trip, day), position - day.position)
        day.position = position


def check_day_count(count: int) -> None:
    if not 1 <= count <= MAX_DAYS:
        raise DayRefused(f"A trip has 1 to {MAX_DAYS} days; this would make {count}.")


# --- becoming multi-day, and going back ---------------------------------------------


def become_multi_day(db: Session, trip: Trip, start_date: date | None) -> None:
    """Sort the entries into days by date, undated ones at the end of Day 1.

    The days run from the earliest entry's to the last one's; `start_date` is
    used only when no entry has a time. Checks before it writes."""
    timed = sorted((leg for leg in trip.legs if entry_time(leg)), key=lambda leg: (entry_time(leg), leg.id))
    if timed:
        first, last = taipei_day(entry_time(timed[0])), taipei_day(entry_time(timed[-1]))
    elif start_date is not None:
        first = last = start_date
    else:
        raise DayRefused("start_date is required to make a trip with no dated entries multi-day.")
    check_day_count((last - first).days + 1)

    untimed = sorted((leg for leg in trip.legs if not entry_time(leg)), key=lambda leg: leg.id)
    trip.shape = TripShape.MULTI_DAY
    trip.start_date = first
    days = [TripDay(position=i) for i in range((last - first).days + 1)]
    trip.days = days
    db.flush()
    for day in days:
        on_day = [leg for leg in timed if taipei_day(entry_time(leg)) == day.date]
        if day.position == 0:
            on_day += untimed
        for position, leg in enumerate(on_day):
            leg.section, leg.day_id, leg.position = None, day.id, position


def leave_multi_day(db: Session, trip: Trip, shape: TripShape) -> None:
    """Drop the days. Refused while something would be lost or hidden."""
    places = sum(1 for leg in trip.legs if leg.entry_type != EntryType.TRANSPORT)
    written = sum(1 for day in trip.days if _filled(day.title) or _filled(day.notes))
    blocking = []
    if places:
        blocking.append(f"{places} {'entry is a spot or sleep' if places == 1 else 'entries are spots or sleeps'}")
    if written:
        blocking.append(f"{written} {'day has' if written == 1 else 'days have'} a title or remark")
    if blocking:
        raise DayRefused(
            f"Cannot make the trip {shape.value.replace('_', '-')}: {'; '.join(blocking)}. Delete them first."
        )
    section = Leg.OUTBOUND if shape == TripShape.ROUND_TRIP else None
    for leg in trip.legs:
        leg.day_id, leg.position, leg.section = None, None, section
    # The entries let go of their days before the days are deleted: the
    # foreign key cascades.
    db.flush()
    trip.days = []
    trip.shape = shape
    trip.start_date = None


def _filled(value: str | None) -> bool:
    return bool(value and value.strip())
