"""Where an entry goes in a day: timed ones read in time order, untimed ones
stay where they were put. Pure, so every shape of day is cheap to spell out."""

from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from app.constants import TAIPEI
from app.services.domain.trip_days import in_time_order, placed, time_refusal


def entry(name, hour=None, end=None):
    at = lambda h: None if h is None else datetime(2026, 12, 30, h, tzinfo=TAIPEI)  # noqa: E731
    return SimpleNamespace(name=name, departs_at=at(hour), arrives_at=at(end))


def names(entries):
    return [e.name for e in entries]


#: 9:00, untimed, 14:00, untimed - an untimed entry on both sides of a timed one.
DAY = [entry("nine", 9), entry("u1"), entry("two", 14), entry("u2")]


@pytest.mark.parametrize(
    ("new", "index", "expected"),
    [
        # Untimed: exactly where asked, between two timed ones included.
        (entry("x"), 1, ["nine", "x", "u1", "two", "u2"]),
        (entry("x"), 0, ["x", "nine", "u1", "two", "u2"]),
        (entry("x"), None, ["nine", "u1", "two", "u2", "x"]),
        # Timed and asked for a place that fits: kept.
        (entry("x", 12), 1, ["nine", "x", "u1", "two", "u2"]),
        (entry("x", 12), 2, ["nine", "u1", "x", "two", "u2"]),
        # Timed and misplaced: before the first later one, after its untimed.
        (entry("x", 12), None, ["nine", "u1", "x", "two", "u2"]),
        (entry("x", 8), None, ["x", "nine", "u1", "two", "u2"]),
        (entry("x", 20), 0, ["nine", "u1", "two", "u2", "x"]),
        # Equal times may be in either order, so both places are kept.
        (entry("x", 9), 0, ["x", "nine", "u1", "two", "u2"]),
        (entry("x", 9), 1, ["nine", "x", "u1", "two", "u2"]),
        # Only an end: that is its time.
        (entry("x", None, 12), None, ["nine", "u1", "x", "two", "u2"]),
    ],
)
def test_where_an_entry_goes(new, index, expected):
    assert names(placed(DAY, new, index)) == expected


def test_time_order_ignores_untimed_entries_and_can_fail():
    assert in_time_order(DAY)
    assert not in_time_order(list(reversed(DAY)))


def times(start, end, start_offset=None):
    return SimpleNamespace(departs_at=start, arrives_at=end,
                           departs_utc_offset=start_offset, arrives_utc_offset=None)


def test_times_belong_to_the_day_but_an_end_may_be_later():
    day = SimpleNamespace(date=datetime(2026, 12, 30).date())
    noon = datetime(2026, 12, 30, 12, tzinfo=TAIPEI)
    assert time_refusal(day, times(noon, noon + timedelta(days=1))) is None
    assert time_refusal(day, times(None, noon + timedelta(days=1))) is None
    assert "departs_at" in time_refusal(day, times(noon + timedelta(days=1), None))
    assert "arrives_at" in time_refusal(day, times(None, noon - timedelta(days=1)))
    # 00:30 in Taipei is still the day before in UTC: the Taipei day counts.
    assert time_refusal(day, times(datetime(2026, 12, 30, 0, 30, tzinfo=TAIPEI), None)) is None


def test_an_attached_meal_may_start_later_but_not_earlier():
    day = SimpleNamespace(date=datetime(2026, 12, 30).date())
    noon = datetime(2026, 12, 30, 12, tzinfo=TAIPEI)
    assert time_refusal(day, times(noon + timedelta(days=1), None), attached=True) is None
    assert "departs_at" in time_refusal(day, times(noon - timedelta(days=1), None), attached=True)


def test_the_day_is_the_one_where_the_time_is():
    day = SimpleNamespace(date=datetime(2026, 12, 30).date())
    late = datetime(2026, 12, 29, 23, 30, tzinfo=TAIPEI)  # 00:30 on the 30th at UTC+9
    assert time_refusal(day, times(late, None)) is not None
    assert time_refusal(day, times(late, None, start_offset=540)) is None
