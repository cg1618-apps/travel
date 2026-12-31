"""Which lists and trips are current: the dashboard's rule, and the sheet's.

`onDashboard` in `frontend/src/lib/kinds.js` is the rule the screens use, and
the sheet backup needs the same answer for its readable tabs. It is written
again here rather than served, because the backup runs with no browser - the
nightly timer is a shell. Two copies of a rule drift, so
`tests/unit/test_dashboard_rule.py` pins this one to the cases `kinds.test.js`
pins the other to: changing either without the other turns a test red.
"""

from collections.abc import Callable, Iterable, Sequence
from datetime import datetime, time
from typing import TypeVar

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.constants import TAIPEI, Kind, Usage
from app.models import PackingList, Trip, TripLeg
from app.services.domain.trip import trip_start

Row = TypeVar("Row")

#: The usages a 一般 row must have to be on the dashboard.
CURRENT = (Usage.IN_USE, Usage.UPCOMING)


def start_of(row: PackingList | Trip) -> datetime | None:
    """When a dashboard row starts, or None when it has no start.

    A trip: Day 1 at Taipei 00:00 when it is multi-day, else its earliest entry
    departure. A list: its effective departure
    date (the linked leg's Taipei day, else its own), at Taipei 00:00, so a
    list and a trip on the same day compare by the trip's clock time.
    """
    if isinstance(row, Trip):
        return trip_start(row)
    day = row.effective_departure_at
    return None if day is None else datetime.combine(day, time(), tzinfo=TAIPEI)


def soonest_first(
    rows: Iterable[Row], start: Callable[[Row], datetime | None] = start_of
) -> list[Row]:
    """By start, a row with none last. Rows that tie, including every row with
    no start, keep the order they came in (the sort is stable)."""
    return sorted(rows, key=lambda row: _start_key(start(row)))


def on_dashboard(
    rows: Iterable[Row], start: Callable[[Row], datetime | None] = start_of
) -> list[Row]:
    """一般 rows that are 使用中 or 未來使用, soonest start first.

    `start` is `start_of` unless a caller - the pinning test - supplies its own.
    """
    current = (row for row in rows if row.kind == Kind.FREE and row.usage in CURRENT)
    return soonest_first(current, start)


#: A stand-in so a missing start still compares; `value is None` already
#: puts those rows last, and among themselves they tie.
_NO_START = datetime.min.replace(tzinfo=TAIPEI)


def _start_key(value: datetime | None) -> tuple[bool, datetime]:
    return (value is None, _NO_START if value is None else value)


def readable_set(db: Session) -> tuple[list[PackingList], list[Trip]]:
    """The lists and trips the sheet gets a readable tab for, in tab order.

    Trips are the dashboard's. Lists are the dashboard's **plus** every list
    linked from a leg of one of those trips, whatever its own kind or usage:
    a trip in use whose return list nobody has marked 使用中 yet is exactly the
    case where the app dies mid-trip and the sheet is all there is.

    The rows start newest created first, then
    highest id - and the dashboard sorts them soonest start first, so a tab
    sits where the screen would put it. The linked extras follow the
    dashboard lists, trip by trip in that same order and leg by leg in
    departure order.
    """
    lists = db.scalars(
        select(PackingList)
        .options(selectinload(PackingList.items), selectinload(PackingList.trip_leg))
        .order_by(PackingList.created_at.desc(), PackingList.id.desc())
    ).all()
    trips = on_dashboard(
        db.scalars(
            select(Trip)
            .options(selectinload(Trip.legs).selectinload(TripLeg.packing_list))
            .order_by(Trip.created_at.desc(), Trip.id.desc())
        ).all()
    )
    return _with_linked(on_dashboard(lists), trips), trips


def _with_linked(lists: Sequence[PackingList], trips: Sequence[Trip]) -> list[PackingList]:
    chosen = list(lists)
    seen = {row.id for row in chosen}
    for trip in trips:
        for leg in (row for entry in trip.legs for row in (entry, *entry.meals)):
            if leg.packing_list is not None and leg.packing_list.id not in seen:
                seen.add(leg.packing_list.id)
                chosen.append(leg.packing_list)
    return chosen
