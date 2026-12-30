"""多日 trips over the API: days, spots and sleeps, order, dates, shape changes
and copies. Most of it is refusals, so the fixture is a full plan: two days,
timed and untimed entries, a backup, and a sleep that ends on the next day.
"""

from datetime import datetime

import pytest

from app.constants import TAIPEI


def at(day, clock):
    return f"2026-12-{day}T{clock}:00+08:00"


def local(value):
    return datetime.fromisoformat(value).astimezone(TAIPEI).strftime("%d %H:%M") if value else None


def read(client, trip):
    return client.get(f"/api/trips/{trip['id']}").json()


def add(client, trip, day, entry_type, name, **fields):
    places = {"from_place": name, "to_place": "x"} if entry_type == "transport" else {"place": name}
    body = {"entry_type": entry_type, "day_id": trip["days"][day]["id"], **places, **fields}
    return client.post(f"/api/trips/{trip['id']}/legs", json=body)


def names(trip, day):
    day_id = trip["days"][day]["id"]
    return [leg["from_place"] or leg["place"] for leg in trip["legs"] if leg["day_id"] == day_id]


def find(trip, name):
    return next(leg for leg in trip["legs"] if name in (leg["from_place"], leg["place"]))


@pytest.fixture
def plan(client):
    trip = client.post(
        "/api/trips",
        json={"name": "東京", "shape": "multi_day", "start_date": "2026-12-20", "day_count": 2},
    ).json()
    for args in [
        (0, "transport", "train", {"departs_at": at(20, "09:00"), "arrives_at": at(20, "10:00")}),
        (0, "spot", "museum", {}),
        (0, "spot", "lunch", {"departs_at": at(20, "12:00")}),
        (0, "lodging", "hotel", {"departs_at": at(20, "18:00"), "arrives_at": at(21, "11:00"),
                                 "room_type": "雙人房", "room_number": "808", "price": 3000,
                                 "booking_code": "ABC", "companions": "小明"}),
        (1, "spot", "park", {"departs_at": at(21, "09:00")}),
    ]:
        response = add(client, trip, *args[:3], **args[3])
        assert response.status_code == 201, response.text
    lunch = find(read(client, trip), "lunch")
    backup = client.post(
        f"/api/trip-legs/{lunch['id']}/backups",
        json={"entry_type": "spot", "place": "ramen", "departs_at": at(20, "15:00")},
    )
    assert backup.status_code == 201, backup.text
    return read(client, trip)


def test_a_plan_reads_back_day_by_day(plan):
    assert (plan["shape"], plan["start_date"]) == ("multi_day", "2026-12-20")
    assert [day["date"] for day in plan["days"]] == ["2026-12-20", "2026-12-21"]
    assert names(plan, 0) == ["train", "museum", "lunch", "hotel"]
    assert names(plan, 1) == ["park"]
    hotel = find(plan, "hotel")
    assert (hotel["room_type"], hotel["room_number"], hotel["price"], hotel["booking_code"]) == (
        "雙人房", "808", 3000, "ABC")
    assert hotel["has_booking_code"] is True and hotel["has_booked"] is False
    # Only transport fills an empty end.
    assert find(plan, "lunch")["arrives_at"] is None


@pytest.mark.parametrize(
    "fields",
    [
        {"entry_type": "spot"},
        {"entry_type": "spot", "place": "a", "room_type": "b"},
        {"entry_type": "spot", "place": "a", "price": 1},
        {"entry_type": "lodging", "place": "a", "from_place": "b"},
        {"entry_type": "transport", "from_place": "a", "to_place": "b", "companions": "c"},
        {"entry_type": "spot", "place": "a", "has_booked": True},
    ],
)
def test_fields_must_fit_the_kind(client, plan, fields):
    body = {"day_id": plan["days"][0]["id"], **fields}
    assert client.post(f"/api/trips/{plan['id']}/legs", json=body).status_code == 422


def test_patching_refuses_another_kinds_field_and_a_new_kind(client, plan):
    url = f"/api/trip-legs/{find(plan, 'museum')['id']}"
    assert client.patch(url, json={"room_number": "1"}).status_code == 422
    assert client.patch(url, json={"entry_type": "lodging"}).status_code == 422
    assert client.patch(url, json={"place": None}).status_code == 422
    ok = client.patch(url, json={"entry_type": "spot", "companions": "全家"})
    assert ok.status_code == 200 and ok.json()["companions"] == "全家"


def test_spots_need_a_multi_day_trip_and_its_own_day(client, plan):
    plain = client.post("/api/trips", json={"name": "台中"}).json()
    url = f"/api/trips/{plain['id']}/legs"
    train = {"from_place": "a", "to_place": "b"}
    assert client.post(url, json={"entry_type": "spot", "place": "a"}).status_code == 422
    assert client.post(url, json={**train, "day_id": plan["days"][0]["id"]}).status_code == 422
    assert client.post(url, json=train).status_code == 201
    # And a multi-day trip needs a day, one of its own.
    assert client.post(f"/api/trips/{plan['id']}/legs", json=train).status_code == 422
    other = client.post("/api/trips", json={"name": "o", "shape": "multi_day",
                                            "start_date": "2026-12-20"}).json()
    body = {**train, "day_id": other["days"][0]["id"]}
    assert client.post(f"/api/trips/{plan['id']}/legs", json=body).status_code == 422


def test_spots_and_sleeps_never_block_readiness(client, plan):
    assert client.patch(f"/api/trips/{plan['id']}", json={"ticket_status": "bought"}).json()["ready"] is False
    client.delete(f"/api/trip-legs/{find(plan, 'train')['id']}")
    assert read(client, plan)["ready"] is True


# --- order ------------------------------------------------------------------------


def test_adding_after_an_entry(client, plan):
    train = find(plan, "train")
    assert add(client, plan, 0, "spot", "cafe", after_id=train["id"]).status_code == 201
    assert names(read(client, plan), 0) == ["train", "cafe", "museum", "lunch", "hotel"]
    # An entry on another day is not a place on this one.
    assert add(client, plan, 0, "spot", "x", after_id=find(plan, "park")["id"]).status_code == 422


def test_a_new_time_moves_only_an_entry_that_is_out_of_order(client, plan):
    url = f"/api/trip-legs/{find(plan, 'lunch')['id']}"
    client.patch(url, json={"departs_at": at(20, "13:00")})
    assert names(read(client, plan), 0) == ["train", "museum", "lunch", "hotel"]
    client.patch(url, json={"departs_at": at(20, "08:00")})
    assert names(read(client, plan), 0) == ["lunch", "train", "museum", "hotel"]
    client.patch(url, json={"departs_at": None})
    assert names(read(client, plan), 0) == ["lunch", "train", "museum", "hotel"]


def test_ordering_a_day(client, plan):
    url = f"/api/trip-days/{plan['days'][0]['id']}/order"
    ids = {name: find(plan, name)["id"] for name in names(plan, 0)}
    order = lambda *keys: client.put(url, json={"ids": [ids[k] for k in keys]})  # noqa: E731
    assert order("train", "lunch", "museum", "hotel").status_code == 200
    assert names(read(client, plan), 0) == ["train", "lunch", "museum", "hotel"]
    refused = order("lunch", "train", "museum", "hotel")
    assert refused.status_code == 422 and "time order" in refused.json()["detail"]
    assert order("train", "lunch", "museum").status_code == 422
    assert names(read(client, plan), 0) == ["train", "lunch", "museum", "hotel"]


def test_promoting_a_backup_replaces_the_entry_by_its_new_time(client, plan):
    add(client, plan, 0, "spot", "tea", departs_at=at(20, "14:00"))
    backup = find(plan, "lunch")["backups"][0]
    assert client.post(f"/api/trip-legs/{backup['id']}/promote").status_code == 200
    assert names(read(client, plan), 0) == ["train", "museum", "tea", "ramen", "hotel"]


def test_a_backup_is_its_entrys_kind_and_has_no_day(client, plan):
    url = f"/api/trip-legs/{find(plan, 'museum')['id']}/backups"
    spot = {"entry_type": "spot", "place": "zoo"}
    assert client.post(url, json={"entry_type": "lodging", "place": "zoo"}).status_code == 422
    assert client.post(url, json={**spot, "day_id": plan["days"][0]["id"]}).status_code == 422
    assert client.post(url, json={**spot, "departs_at": at(21, "09:00")}).status_code == 422
    made = client.post(url, json={**spot, "departs_at": at(20, "09:00")})
    assert made.status_code == 201
    backup = f"/api/trip-legs/{made.json()['id']}"
    assert client.patch(backup, json={"departs_at": at(21, "09:00")}).status_code == 422
    assert client.patch(backup, json={"day_id": plan["days"][1]["id"]}).status_code == 422
    assert client.patch(backup, json={"departs_at": at(20, "10:00")}).status_code == 200


# --- dates ------------------------------------------------------------------------


def test_a_time_on_another_day_is_refused(client, plan):
    assert add(client, plan, 0, "spot", "x", departs_at=at(21, "09:00")).status_code == 422
    url = f"/api/trip-legs/{find(plan, 'museum')['id']}"
    assert client.patch(url, json={"departs_at": at(21, "09:00")}).status_code == 422
    assert client.patch(url, json={"departs_at": at(20, "11:00")}).status_code == 200


def test_moving_an_entry_takes_its_times_and_backups_along(client, plan):
    lunch = find(plan, "lunch")
    moved = client.patch(f"/api/trip-legs/{lunch['id']}", json={"day_id": plan["days"][1]["id"]})
    assert moved.status_code == 200
    assert local(moved.json()["departs_at"]) == "21 12:00"
    assert local(moved.json()["backups"][0]["departs_at"]) == "21 15:00"
    assert names(read(client, plan), 1) == ["park", "lunch"]


def test_reordering_days_swaps_the_dates_of_their_entries(client, plan):
    first, second = (day["id"] for day in plan["days"])
    trip = client.put(f"/api/trips/{plan['id']}/days/order", json={"ids": [second, first]}).json()
    assert [day["id"] for day in trip["days"]] == [second, first]
    assert local(find(trip, "park")["departs_at"]) == "20 09:00"
    hotel, lunch = find(trip, "hotel"), find(trip, "lunch")
    assert (local(hotel["departs_at"]), local(hotel["arrives_at"])) == ("21 18:00", "22 11:00")
    assert local(lunch["backups"][0]["departs_at"]) == "21 15:00"
    refused = client.put(f"/api/trips/{plan['id']}/days/order", json={"ids": [first]})
    assert refused.status_code == 422


def test_adding_and_deleting_days_moves_the_later_ones(client, plan):
    first = plan["days"][0]["id"]
    trip = client.post(f"/api/trips/{plan['id']}/days", json={"after_id": first, "title": "休息"})
    assert trip.status_code == 201
    trip = trip.json()
    assert [day["title"] for day in trip["days"]] == [None, "休息", None]
    assert local(find(trip, "park")["departs_at"]) == "22 09:00"

    assert client.delete(f"/api/trip-days/{first}").status_code == 204
    trip = read(client, plan)
    assert [leg["place"] for leg in trip["legs"]] == ["park"]
    assert local(find(trip, "park")["departs_at"]) == "21 09:00"

    client.delete(f"/api/trip-days/{trip['days'][0]['id']}")
    last = read(client, plan)["days"]
    assert len(last) == 1
    assert client.delete(f"/api/trip-days/{last[0]['id']}").status_code == 422


def test_a_trip_has_at_most_sixty_days(client):
    body = {"name": "t", "shape": "multi_day", "start_date": "2026-12-20"}
    assert client.post("/api/trips", json={**body, "day_count": 61}).status_code == 422
    trip = client.post("/api/trips", json={**body, "day_count": 59}).json()
    url = f"/api/trips/{trip['id']}/days"
    assert client.post(url, json={}).status_code == 201
    assert client.post(url, json={}).status_code == 422


def test_a_days_title_and_remark(client, plan):
    url = f"/api/trip-days/{plan['days'][1]['id']}"
    day = client.patch(url, json={"title": "上野", "notes": "早起"}).json()["days"][1]
    assert (day["title"], day["notes"]) == ("上野", "早起")
    assert client.patch("/api/trip-days/999999", json={}).status_code == 404


def test_moving_the_start_date_moves_everything(client, plan):
    url = f"/api/trips/{plan['id']}"
    trip = client.patch(url, json={"start_date": "2026-12-25"}).json()
    assert local(find(trip, "train")["departs_at"]) == "25 09:00"
    assert local(find(trip, "lunch")["backups"][0]["departs_at"]) == "25 15:00"
    assert client.patch(url, json={"start_date": None}).status_code == 422
    plain = client.post("/api/trips", json={"name": "p"}).json()
    refused = client.patch(f"/api/trips/{plain['id']}", json={"start_date": "2026-12-25"})
    assert refused.status_code == 422


def test_a_list_linked_to_an_untimed_entry_takes_its_days_date(client, plan):
    packing = client.post("/api/packing-lists", json={"name": "l"}).json()
    client.patch(f"/api/trip-legs/{find(plan, 'museum')['id']}", json={"packing_list_id": packing["id"]})
    row = client.get(f"/api/packing-lists/{packing['id']}").json()
    assert (row["departure_at"], row["departure_source"]) == ("2026-12-20", "trip_leg")


# --- shape ------------------------------------------------------------------------


@pytest.fixture
def round_trip(client):
    trip = client.post("/api/trips", json={"name": "r", "shape": "round_trip"}).json()
    for name, fields in [
        ("back", {"section": "return", "departs_at": at(22, "09:00")}),
        ("undated", {}),
        ("out", {"departs_at": at(20, "09:00")}),
    ]:
        client.post(f"/api/trips/{trip['id']}/legs", json={"from_place": name, "to_place": "x", **fields})
    return trip


def test_a_round_trip_becomes_days_and_goes_back(client, round_trip):
    url = f"/api/trips/{round_trip['id']}"
    client.patch(url, json={"return_title": "回家"})
    refused = client.patch(url, json={"shape": "multi_day"})
    assert refused.status_code == 422 and "return" in refused.json()["detail"]
    trip = client.patch(url, json={"shape": "multi_day", "return_title": None}).json()
    assert (trip["start_date"], len(trip["days"])) == ("2026-12-20", 3)
    assert [names(trip, i) for i in range(3)] == [["out", "undated"], [], ["back"]]
    assert {leg["section"] for leg in trip["legs"]} == {None}

    back = client.patch(url, json={"shape": "round_trip"}).json()
    assert (back["days"], back["start_date"]) == ([], None)
    assert {(leg["day_id"], leg["section"]) for leg in back["legs"]} == {(None, "outbound")}
    assert len(back["legs"]) == 3


def test_leaving_days_is_refused_while_something_would_be_lost(client, plan):
    url = f"/api/trips/{plan['id']}"
    assert "spots or sleeps" in client.patch(url, json={"shape": "one_way"}).json()["detail"]
    for leg in plan["legs"]:
        if leg["entry_type"] != "transport":
            client.delete(f"/api/trip-legs/{leg['id']}")
    day = f"/api/trip-days/{plan['days'][0]['id']}"
    client.patch(day, json={"notes": "x"})
    assert client.patch(url, json={"shape": "one_way"}).status_code == 422
    client.patch(day, json={"notes": None})
    assert client.patch(url, json={"shape": "one_way"}).json()["shape"] == "one_way"
    assert len(read(client, plan)["legs"]) == 1


def test_an_undated_trip_needs_a_start_date_to_become_days(client):
    trip = client.post("/api/trips", json={"name": "u"}).json()
    url = f"/api/trips/{trip['id']}"
    assert client.patch(url, json={"shape": "multi_day"}).status_code == 422
    made = client.patch(url, json={"shape": "multi_day", "start_date": "2026-12-20"})
    assert made.status_code == 200 and made.json()["start_date"] == "2026-12-20"


def test_a_trip_spread_too_far_cannot_become_days(client, round_trip):
    leg = {"from_place": "far", "to_place": "x", "departs_at": "2027-06-01T09:00:00+08:00"}
    far = client.post(f"/api/trips/{round_trip['id']}/legs", json=leg).json()
    url = f"/api/trips/{round_trip['id']}"
    assert client.patch(url, json={"shape": "multi_day"}).status_code == 422
    client.delete(f"/api/trip-legs/{far['id']}")
    assert client.patch(url, json={"shape": "multi_day"}).status_code == 200


def test_hidden_outbound_text_on_a_one_way_trip_does_not_block_days(client):
    trip = client.post("/api/trips", json={"name": "h", "shape": "round_trip"}).json()
    url = f"/api/trips/{trip['id']}"
    client.patch(url, json={"outbound_notes": "靠窗", "shape": "one_way"})
    made = client.patch(url, json={"shape": "multi_day", "start_date": "2026-12-20"})
    assert made.status_code == 200


# --- creating and copying -----------------------------------------------------------


def test_a_new_plan_needs_a_start_date(client):
    assert client.post("/api/trips", json={"name": "x", "shape": "multi_day"}).status_code == 422


def test_a_copy_moves_the_days_and_resets_the_booking(client, plan):
    packing = client.post("/api/packing-lists", json={"name": "行李"}).json()
    client.patch(f"/api/trip-legs/{find(plan, 'hotel')['id']}", json={"packing_list_id": packing["id"]})
    client.patch(f"/api/trip-days/{plan['days'][0]['id']}", json={"title": "抵達"})
    body = {"name": "copy", "copy_from_id": plan["id"]}
    assert client.post("/api/trips", json=body).status_code == 422
    copy = client.post("/api/trips", json={**body, "start_date": "2026-12-27"}).json()
    assert [day["date"] for day in copy["days"]] == ["2026-12-27", "2026-12-28"]
    assert copy["days"][0]["title"] == "抵達"
    assert names(copy, 0) == ["train", "museum", "lunch", "hotel"]
    hotel = find(copy, "hotel")
    assert (local(hotel["departs_at"]), local(hotel["arrives_at"])) == ("27 18:00", "28 11:00")
    assert (hotel["room_type"], hotel["price"], hotel["companions"]) == ("雙人房", 3000, "小明")
    assert (hotel["room_number"], hotel["booking_code"]) == (None, None)
    assert local(find(copy, "lunch")["backups"][0]["departs_at"]) == "27 15:00"
    assert copy["unlinked_from"] == [
        {"from_place": None, "to_place": None, "place": "hotel", "packing_list_name": "行李"}
    ]
    assert names(read(client, plan), 0) == ["train", "museum", "lunch", "hotel"]


def test_deleting_a_plan_deletes_it_all(client, plan):
    assert client.delete(f"/api/trips/{plan['id']}").status_code == 204
    assert client.get(f"/api/trips/{plan['id']}").status_code == 404
