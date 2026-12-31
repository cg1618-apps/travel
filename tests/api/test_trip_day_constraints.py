"""What the database itself refuses about days, spots and sleeps, whatever the
router let through. Each refusal is one change to a row that is accepted."""

from datetime import date

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Trip, TripDay, TripLeg


@pytest.fixture
def day(db_session):
    trip = Trip(name="t", shape="multi_day", start_date=date(2026, 12, 20))
    trip.days = [TripDay(position=0)]
    db_session.add(trip)
    db_session.flush()
    return trip.days[0]


VALID = {
    "transport": {"from_place": "a", "to_place": "b"},
    "spot": {"place": "a", "companions": "b"},
    "meal": {"place": "a", "companions": "b", "content": "c"},
    "lodging": {"place": "a", "room_type": "b", "room_number": "c", "price": 1,
                "booking_code": "d"},
}


def store(db, day, entry_type, **changes):
    fields = {"trip_id": day.trip_id, "day_id": day.id, "position": 0, **VALID[entry_type]}
    db.add(TripLeg(entry_type=entry_type, **{**fields, **changes}))
    db.flush()


@pytest.mark.parametrize("entry_type", VALID)
def test_each_kind_is_accepted(db_session, day, entry_type):
    store(db_session, day, entry_type)


@pytest.mark.parametrize(
    ("entry_type", "changes", "constraint"),
    [
        ("transport", {"to_place": None}, "places_fit_entry_type"),
        ("transport", {"place": "x"}, "places_fit_entry_type"),
        ("transport", {"companions": "x"}, "places_fit_entry_type"),
        ("spot", {"place": None}, "places_fit_entry_type"),
        ("spot", {"transport_type": "hsr"}, "places_fit_entry_type"),
        ("spot", {"room_type": "x"}, "room_only_on_lodging"),
        ("spot", {"price": 1}, "spot_has_no_booking"),
        ("meal", {"price": 1}, "spot_has_no_booking"),
        ("transport", {"content": "x"}, "content_only_on_spot_or_meal"),
        ("lodging", {"content": "x"}, "content_only_on_spot_or_meal"),
        ("spot", {"position": None}, "position_iff_day"),
        ("spot", {"section": "return"}, "day_has_no_section"),
    ],
)
def test_each_misfit_is_refused(db_session, day, entry_type, changes, constraint):
    with pytest.raises(IntegrityError, match=constraint):
        store(db_session, day, entry_type, **changes)


def test_a_backup_has_no_day(db_session, day):
    store(db_session, day, "spot")
    entry = db_session.query(TripLeg).filter_by(day_id=day.id).one()
    backup = {"backup_of_id": entry.id}
    store(db_session, day, "spot", **backup, day_id=None, position=None)
    with pytest.raises(IntegrityError, match="backup_has_no_day"):
        store(db_session, day, "spot", **backup)


@pytest.mark.parametrize("fields", [{"shape": "multi_day"}, {"start_date": date(2026, 12, 20)}])
def test_a_start_date_goes_with_days(db_session, fields):
    db_session.add(Trip(name="t", **fields))
    with pytest.raises(IntegrityError, match="start_date_iff_multi_day"):
        db_session.flush()
