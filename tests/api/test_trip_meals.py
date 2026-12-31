"""Meals attached to an entry, 彈性時間 and UTC offsets, over the API.

The refusals share fixtures with the cases that are allowed: a two-day plan with
a train, a museum, a hotel and a dinner, and a one-way trip with one train.
"""

import pytest


def at(day, clock, offset="+08:00"):
    return f"2026-12-{day}T{clock}:00{offset}"


def read(client, trip):
    return client.get(f"/api/trips/{trip['id']}").json()


def add(client, trip, entry_type, name, day=None, **fields):
    places = {"from_place": name, "to_place": "x"} if entry_type == "transport" else {"place": name}
    if day is not None:
        fields["day_id"] = trip["days"][day]["id"]
    return client.post(
        f"/api/trips/{trip['id']}/legs", json={"entry_type": entry_type, **places, **fields}
    )


def patch(client, leg, **changes):
    return client.patch(f"/api/trip-legs/{leg['id']}", json=changes)


def find(trip, name):
    rows = [row for leg in trip["legs"] for row in (leg, *leg["meals"])]
    return next(row for row in rows if name in (row["from_place"], row["place"]))


def names(trip, day):
    day_id = trip["days"][day]["id"]
    return [leg["from_place"] or leg["place"] for leg in trip["legs"] if leg["day_id"] == day_id]


@pytest.fixture
def plan(client):
    trip = client.post(
        "/api/trips",
        json={"name": "東京", "shape": "multi_day", "start_date": "2026-12-20", "day_count": 2},
    ).json()
    for entry_type, name, fields in [
        ("transport", "train", {"departs_at": at(20, "09:00"), "arrives_at": at(20, "11:00")}),
        ("spot", "museum", {}),
        ("meal", "dinner", {"departs_at": at(20, "17:00")}),
        ("lodging", "hotel", {"departs_at": at(20, "18:00"), "arrives_at": at(21, "11:00")}),
    ]:
        response = add(client, trip, entry_type, name, day=0, **fields)
        assert response.status_code == 201, response.text
    return read(client, trip)


@pytest.fixture
def one_way(client):
    trip = client.post("/api/trips", json={"name": "台中"}).json()
    assert add(client, trip, "transport", "train").status_code == 201
    return read(client, trip)


def attach(client, trip, to, name="bento", **fields):
    return add(client, trip, "meal", name, attached_to_id=find(trip, to)["id"], **fields)


# --- the fields ---------------------------------------------------------------------


def test_a_meal_has_a_type_and_a_location_beside_its_title(client, plan):
    dinner = find(plan, "dinner")
    assert (dinner["meal_type"], dinner["location"]) == (None, None)
    changed = patch(client, dinner, meal_type="dinner", location="新宿")
    assert changed.status_code == 200
    assert (changed.json()["place"], changed.json()["location"]) == ("dinner", "新宿")
    assert patch(client, dinner, meal_type="brunch").status_code == 422
    # Null again: the type is optional.
    assert patch(client, dinner, meal_type=None).json()["meal_type"] is None


def test_only_a_meal_has_them(client, plan):
    museum = find(plan, "museum")
    assert patch(client, museum, location="上野").status_code == 422
    assert patch(client, museum, meal_type="lunch").status_code == 422


# --- attaching ----------------------------------------------------------------------


@pytest.mark.parametrize("to", ["train", "museum", "hotel"])
def test_a_meal_can_be_created_inside_any_other_entry(client, plan, to):
    response = attach(client, plan, to, meal_type="lunch")
    assert response.status_code == 201, response.text
    after = read(client, plan)
    assert [meal["place"] for meal in find(after, to)["meals"]] == ["bento"]
    # It is in its entry and not also in the day.
    assert names(after, 0) == names(plan, 0)
    assert response.json()["day_id"] is None


@pytest.mark.parametrize("shape", ["one_way", "round_trip"])
def test_a_trip_without_days_has_attached_meals_only(client, one_way, shape):
    if shape == "round_trip":
        client.patch(f"/api/trips/{one_way['id']}", json={"shape": shape})
    assert add(client, one_way, "meal", "loose").status_code == 422
    assert attach(client, one_way, "train").status_code == 201
    meal = find(read(client, one_way), "bento")
    assert meal["section"] is None
    # There is no day to give it back.
    assert patch(client, meal, attached_to_id=None).status_code == 422
    assert find(read(client, one_way), "bento")["attached_to_id"] == meal["attached_to_id"]


def test_what_cannot_hold_a_meal_or_be_attached(client, plan, one_way):
    dinner, museum = find(plan, "dinner"), find(plan, "museum")
    assert attach(client, plan, "dinner").status_code == 422
    assert patch(client, museum, attached_to_id=find(plan, "train")["id"]).status_code == 422
    assert patch(client, dinner, attached_to_id=find(one_way, "train")["id"]).status_code == 422
    assert attach(client, plan, "train", day=0).status_code == 422
    backup = client.post(
        f"/api/trip-legs/{museum['id']}/backups", json={"entry_type": "spot", "place": "zoo"}
    ).json()
    assert patch(client, dinner, attached_to_id=backup["id"]).status_code == 422
    # The same meal does go in an entry that can hold it.
    assert patch(client, dinner, attached_to_id=museum["id"]).status_code == 200


def test_attaching_keeps_the_time_and_detaching_gives_the_day_back(client, plan):
    dinner, hotel = find(plan, "dinner"), find(plan, "hotel")
    attached = patch(client, dinner, attached_to_id=hotel["id"]).json()
    assert attached["departs_at"] == dinner["departs_at"]
    assert names(read(client, plan), 0) == ["train", "museum", "hotel"]
    detached = patch(client, dinner, attached_to_id=None)
    assert detached.status_code == 200, detached.text
    # Asked for after the hotel, but 17:00 comes before 18:00.
    assert names(read(client, plan), 0) == ["train", "museum", "dinner", "hotel"]


def test_the_breakfast_after_a_sleep_is_on_the_next_day(client, plan):
    created = attach(client, plan, "hotel", "breakfast", departs_at=at(21, "08:00"))
    assert created.status_code == 201, created.text
    assert attach(client, plan, "hotel", "early", departs_at=at(19, "08:00")).status_code == 422
    assert patch(client, created.json(), attached_to_id=None).status_code == 200
    assert names(read(client, plan), 1) == ["breakfast"]


def test_deleting_an_entry_gives_its_meals_a_day(client, plan):
    attach(client, plan, "museum", "first")
    attach(client, plan, "museum", "second")
    assert client.delete(f"/api/trip-legs/{find(plan, 'museum')['id']}").status_code == 204
    after = read(client, plan)
    assert names(after, 0) == ["train", "first", "second", "dinner", "hotel"]


def test_a_meal_after_the_last_day_moves_back_to_it(client, plan):
    late = add(client, plan, "lodging", "inn", day=1, departs_at=at(21, "18:00")).json()
    attach(client, read(client, plan), "inn", "breakfast", departs_at=at(22, "08:00"))
    client.delete(f"/api/trip-legs/{late['id']}")
    after = read(client, plan)
    assert names(after, 1) == ["breakfast"]
    assert find(after, "breakfast")["departs_at"][:10] in ("2026-12-21", "2026-12-20")


def test_without_days_deleting_an_entry_deletes_its_meals(client, one_way):
    meal = attach(client, one_way, "train").json()
    client.delete(f"/api/trip-legs/{find(one_way, 'train')['id']}")
    assert read(client, one_way)["legs"] == []
    assert patch(client, meal, notes="x").status_code == 404


def test_a_meal_moves_with_its_entry(client, plan):
    attach(client, plan, "train", departs_at=at(20, "10:00"))
    moved = patch(client, find(plan, "train"), day_id=plan["days"][1]["id"])
    assert moved.status_code == 200
    from datetime import datetime

    after = read(client, plan)
    meal = datetime.fromisoformat(find(after, "bento")["departs_at"])
    assert meal == datetime.fromisoformat(at(21, "10:00"))


def test_a_copy_carries_attached_meals_and_reports_their_lists(client, plan):
    packing = client.post("/api/packing-lists", json={"name": "便當"}).json()
    created = attach(client, plan, "train", departs_at=at(20, "10:00"), meal_type="lunch",
                     packing_list_id=packing["id"])
    assert created.status_code == 201
    # The list takes its date from the meal, as from any entry.
    listed = client.get(f"/api/packing-lists/{packing['id']}").json()
    assert listed["departure_at"] == "2026-12-20"
    copy = client.post(
        "/api/trips", json={"name": "copy", "copy_from_id": plan["id"], "start_date": "2026-12-27"}
    ).json()
    meal = find(copy, "bento")
    assert (meal["meal_type"], meal["packing_list_id"]) == ("lunch", None)
    assert meal["attached_to_id"] == find(copy, "train")["id"]
    assert [row["packing_list_name"] for row in copy["unlinked_from"]] == ["便當"]


def test_leaving_days_keeps_a_transports_meals_and_counts_the_rest(client, plan):
    attach(client, plan, "train")
    attach(client, plan, "hotel", "breakfast")
    url = f"/api/trips/{plan['id']}"
    refused = client.patch(url, json={"shape": "one_way"})
    assert refused.status_code == 409
    # The museum, the dinner, the hotel and the hotel's breakfast.
    assert "4 spots, meals or sleeps" in refused.json()["detail"]
    after = client.patch(url, json={"shape": "one_way", "shape_confirmed": True}).json()
    [train] = after["legs"]
    assert [meal["place"] for meal in train["meals"]] == ["bento"]


def test_an_attached_meal_has_backups_and_they_promote(client, plan):
    meal = attach(client, plan, "hotel", "breakfast", departs_at=at(21, "08:00")).json()
    backup = client.post(
        f"/api/trip-legs/{meal['id']}/backups",
        json={"entry_type": "meal", "place": "cafe", "departs_at": at(21, "09:00")},
    )
    assert backup.status_code == 201, backup.text
    assert client.post(f"/api/trip-legs/{backup.json()['id']}/promote").status_code == 200
    [now] = find(read(client, plan), "hotel")["meals"]
    assert (now["id"], now["place"], now["backups"][0]["place"]) == (meal["id"], "cafe", "breakfast")


# --- 彈性時間 ------------------------------------------------------------------------


@pytest.mark.parametrize("name", ["train", "museum", "dinner", "hotel"])
def test_any_entry_can_be_flexible_instead_of_timed(client, plan, name):
    entry = find(plan, name)
    assert entry["flexible_time"] is False
    changed = patch(client, entry, flexible_time=True, departs_at=None, arrives_at=None)
    assert changed.status_code == 200, changed.text
    assert (changed.json()["flexible_time"], changed.json()["departs_at"]) == (True, None)


def test_flexible_and_timed_exclude_each_other(client, plan):
    dinner = find(plan, "dinner")
    assert patch(client, dinner, flexible_time=True).status_code == 422
    assert add(client, plan, "meal", "x", day=0, flexible_time=True,
               departs_at=at(20, "12:00")).status_code == 422
    patch(client, dinner, flexible_time=True, departs_at=None)
    # Giving it a time is enough to stop it being flexible.
    timed = patch(client, dinner, departs_at=at(20, "17:00")).json()
    assert timed["flexible_time"] is False


# --- UTC offsets --------------------------------------------------------------------


def test_each_time_has_an_offset_and_the_day_is_the_local_one(client, plan):
    # 00:30 at UTC+9 on the 21st is 23:30 on the 20th in Taiwan.
    flight = {"departs_at": at(21, "00:30", "+09:00"), "arrives_at": at(21, "03:30")}
    assert add(client, plan, "transport", "NRT", day=1, **flight).status_code == 422
    created = add(client, plan, "transport", "NRT", day=1, departs_utc_offset=540, **flight)
    assert created.status_code == 201, created.text
    assert (created.json()["departs_utc_offset"], created.json()["arrives_utc_offset"]) == (540, None)


def test_a_flight_over_the_date_line_can_land_the_day_before(client, plan):
    fields = {"departs_utc_offset": 540, "arrives_utc_offset": -480}
    created = add(client, plan, "transport", "NRT", day=1, departs_at=at(21, "00:30", "+09:00"),
                  arrives_at=at(20, "17:30", "-08:00"), **fields)
    assert created.status_code == 201, created.text


def test_a_filled_arrival_takes_the_departures_offset(client, one_way):
    train = find(one_way, "train")
    changed = patch(client, train, departs_at=at(21, "09:00", "+09:00"), departs_utc_offset=540).json()
    assert changed["arrives_at"] == changed["departs_at"]
    assert changed["arrives_utc_offset"] == 540
    assert patch(client, train, departs_utc_offset=900).status_code == 422
