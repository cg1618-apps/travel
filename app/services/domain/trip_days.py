"""The days of a 多日 trip: the order inside one, and what moves with a date.

Two rules hold everywhere. **Timed entries of a day read in time order**, and
an untimed one sits wherever it was put. **A day's date is its trip's
`start_date` plus its position**, so whatever changes either moves the times of
the entries on it by the same number of days, backups included.

Nothing here raises `HTTPException`; `DayRefused` carries the 422's message.
"""

from collections.abc import Iterable, Sequence
from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

from app.constants import Leg, TripShape
from app.models import Trip, TripDay, TripLeg
from app.models.base import local_day

MAX_DAYS = 60


class DayRefused(ValueError):
    """The change cannot be made to this trip's days."""


# --- order in a day ---------------------------------------------------------------


def entry_time(entry) -> datetime | None:
    """What an entry is ordered by: its start, else its end."""
    return entry.departs_at or entry.arrives_at


def entry_day(entry) -> date | None:
    """The calendar day of `entry_time`, in the UTC offset that time is written in."""
    if entry.departs_at is not None:
        return local_day(entry.departs_at, entry.departs_utc_offset)
    if entry.arrives_at is not None:
        return local_day(entry.arrives_at, entry.arrives_utc_offset)
    return None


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


def time_refusal(day: TripDay, times, *, attached: bool = False) -> str | None:
    """Why these times do not belong on `day`. `times` has an entry's two times
    and their offsets. An end may fall on a later day: a check-out, a night train.
    So may the start of an attached meal: the breakfast after a sleep.

    An end is judged only without a start, which it cannot come before anyway: a
    flight east over the date line lands on the day before it left."""
    if times.departs_at is not None:
        start = local_day(times.departs_at, times.departs_utc_offset)
        if attached and start < day.date:
            return f"departs_at must not be before {day.date.isoformat()}, the day the entry is on."
        if not attached and start != day.date:
            return f"departs_at must be on {day.date.isoformat()}, the day the entry is on."
    elif times.arrives_at is not None and entry_day(times) < day.date:
        return f"arrives_at must not be before {day.date.isoformat()}, the day the entry is on."
    return None


# --- dates ------------------------------------------------------------------------


def shift_entries(entries: Iterable[TripLeg], days: int) -> None:
    """Move the times of `entries`, their backups and their meals by whole days.
    A UTC offset is fixed, so clock times survive."""
    if days == 0:
        return
    for leg in entries:
        if leg.departs_at is not None:
            leg.departs_at += timedelta(days=days)
        if leg.arrives_at is not None:
            leg.arrives_at += timedelta(days=days)
        shift_entries([*leg.backups, *leg.meals], days)


def detach(trip: Trip, meal: TripLeg) -> None:
    """Give an attached meal a place of its own: the day its time is on, or its
    entry's when it has no time. One timed after the trip's last day moves back
    to that day, its times with it. On its entry's own day it goes right after it.
    """
    entry = meal.attached_to
    date_of = entry_day(meal)
    day = entry.day
    if date_of is not None:
        day = next((d for d in trip.days if d.date == date_of), trip.days[-1])
        shift_entries([meal], (day.date - date_of).days)
    index = entries_of(trip, day).index(entry) + 1 if day is entry.day else None
    meal.attached_to_id = None
    put_in_day(trip, day, meal, index)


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


# --- becoming multi-day -------------------------------------------------------------


def joined(texts: Iterable[str | None], separator: str) -> str | None:
    """The texts that say something, as one; None when none does."""
    return separator.join(text.strip() for text in texts if text and text.strip()) or None


def _days_of(entries: Sequence[TripLeg]) -> list[date]:
    return [day for day in map(entry_day, entries) if day is not None]


def _section_dates(trip: Trip, start_date: date | None) -> tuple[date, date]:
    """The day 去程 becomes and the day 回程 becomes; the same day on a one-way
    trip, which has only the one part.

    Each is its earliest entry's day. With no dated entry, 回程 is the day after
    去程's last, and 去程 the day before 回程. `start_date` is used only when no
    entry of the trip has a time.
    """
    back = [leg for leg in trip.legs if leg.section == Leg.RETURN]
    out_days = _days_of([leg for leg in trip.legs if leg.section != Leg.RETURN])
    back_days = _days_of(back)
    if out_days:
        outbound = min(out_days)
    elif back_days:
        outbound = min(back_days) - timedelta(days=1)
    elif start_date is not None:
        outbound = start_date
    else:
        raise DayRefused("start_date is required to make a trip with no dated entries multi-day.")
    if trip.shape != TripShape.ROUND_TRIP:
        return outbound, outbound
    if back_days:
        return outbound, min(back_days)
    return outbound, max(out_days, default=outbound) + timedelta(days=1)


def become_multi_day(db: Session, trip: Trip, start_date: date | None) -> None:
    """Sort the entries into days by date. Nothing is lost.

    去程 is Day 1 and 回程 the day it is really on, else Day 2; each day takes
    that part's title, remark and undated entries, and both when the two are on
    one day. Checks before it writes."""
    outbound, back = _section_dates(trip, start_date)
    dates = [*_days_of(trip.legs), outbound, back]
    first, last = min(dates), max(dates)
    check_day_count((last - first).days + 1)

    timed = sorted((leg for leg in trip.legs if entry_time(leg)), key=lambda leg: (entry_time(leg), leg.id))
    untimed = sorted((leg for leg in trip.legs if not entry_time(leg)), key=lambda leg: leg.id)
    texts = [
        (outbound, trip.outbound_title, trip.outbound_notes),
        (back, trip.return_title, trip.return_notes),
    ]
    trip.shape = TripShape.MULTI_DAY
    trip.start_date = first
    trip.outbound_title = trip.outbound_notes = trip.return_title = trip.return_notes = None
    days = [TripDay(position=i) for i in range((last - first).days + 1)]
    trip.days = days
    db.flush()
    for day in days:
        day.title = joined((title for on, title, _ in texts if on == day.date), " / ")
        day.notes = joined((notes for on, _, notes in texts if on == day.date), "\n")
        on_day = [leg for leg in timed if entry_day(leg) == day.date]
        on_day += [
            leg for leg in untimed
            if (back if leg.section == Leg.RETURN else outbound) == day.date
        ]
        for position, leg in enumerate(on_day):
            leg.day_id, leg.position = day.id, position
    # Only now: which part an entry was in decided its day.
    for leg in trip.legs:
        leg.section = None
