"""連結 under a 備註: on a packing list, a trip, and a trip's entry or backup."""

import pytest

A = {"url": "https://example.invalid/a", "title": "地圖"}
B = {"url": "https://example.invalid/b", "title": None}
PLACES = {"from_place": "台北", "to_place": "東京"}


@pytest.fixture
def trip(client):
    return client.post("/api/trips", json={"name": "東京"}).json()


@pytest.fixture
def entry(client, trip):
    return client.post(f"/api/trips/{trip['id']}/legs", json={**PLACES, "links": [A, B]}).json()


@pytest.fixture(params=["list", "trip", "entry"])
def url(request, client, trip, entry):
    if request.param == "list":
        made = client.post("/api/packing-lists", json={"name": "l"}).json()
        return f"/api/packing-lists/{made['id']}"
    return {"trip": f"/api/trips/{trip['id']}", "entry": f"/api/trip-legs/{entry['id']}"}[request.param]


def test_links_are_replaced_whole_and_in_order(client, url):
    assert client.patch(url, json={"links": [A, B]}).json()["links"] == [A, B]
    assert client.patch(url, json={"links": [B, A]}).json()["links"] == [B, A]
    # A write that does not name them leaves them alone.
    assert client.patch(url, json={"notes": "x"}).json()["links"] == [B, A]
    assert client.patch(url, json={"links": []}).json()["links"] == []


@pytest.mark.parametrize("links", [None, [{"url": " "}]])
def test_a_null_or_a_blank_link_is_a_422(client, url, links):
    client.patch(url, json={"links": [A]})
    assert client.patch(url, json={"links": links}).status_code == 422


def test_a_new_list_and_a_new_entry_take_links(client, entry):
    assert entry["links"] == [A, B]
    made = client.post("/api/packing-lists", json={"name": "l", "links": [A]}).json()
    assert client.get(f"/api/packing-lists/{made['id']}").json()["links"] == [A]


def test_a_backup_has_its_own_and_promoting_swaps_them(client, trip, entry):
    backup = client.post(
        f"/api/trip-legs/{entry['id']}/backups", json={**PLACES, "links": [B]}
    ).json()
    assert backup["links"] == [B]
    promoted = client.post(f"/api/trip-legs/{backup['id']}/promote").json()
    assert promoted["links"] == [B]
    assert promoted["backups"][0]["links"] == [A, B]


def test_a_copied_trip_carries_every_link(client, trip, entry):
    client.post(f"/api/trip-legs/{entry['id']}/backups", json={**PLACES, "links": [B]})
    client.patch(f"/api/trips/{trip['id']}", json={"links": [A]})
    copy = client.post("/api/trips", json={"name": "c", "copy_from_id": trip["id"]}).json()
    assert copy["links"] == [A]
    assert copy["legs"][0]["links"] == [A, B]
    assert copy["legs"][0]["backups"][0]["links"] == [B]
    # Its own rows: clearing the copy's leaves the source's.
    client.patch(f"/api/trips/{copy['id']}", json={"links": []})
    assert client.get(f"/api/trips/{trip['id']}").json()["links"] == [A]
