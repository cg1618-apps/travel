"""What each kind of trip entry - 交通, 景點, 用餐, 住宿 - has and must have.

`leg_types` is the same idea one level down: what each *transport* type shows.
Nothing here raises `HTTPException`; the refusals are 422 sentences.
"""

from collections.abc import Mapping

from app.constants import EntryType
from app.services.domain.leg_types import FLAGS

_TRANSPORT = frozenset(
    {
        "from_place", "to_place", "transport_type", "direction", "ride_type", "service",
        "service_number", "seat", "price", "ticket_type", "booked", "paid", "collected",
        "booking_code", *FLAGS,
    }
)
#: 用餐 is 景點 under another name: the same fields, the same card.
_VISIT = frozenset({"place", "companions", "content"})
#: The fields that belong to some kinds and not others. The times, 備註, 連結, the
#: packing list and where the entry sits belong to all of them.
FIELDS: dict[EntryType, frozenset[str]] = {
    EntryType.TRANSPORT: _TRANSPORT,
    EntryType.SPOT: _VISIT,
    EntryType.MEAL: _VISIT,
    EntryType.LODGING: frozenset(
        {"place", "companions", "room_type", "room_number", "price", "booking_code"}
    ),
}
REQUIRED: dict[EntryType, tuple[str, ...]] = {
    EntryType.TRANSPORT: ("from_place", "to_place"),
    EntryType.SPOT: ("place",),
    EntryType.MEAL: ("place",),
    EntryType.LODGING: ("place",),
}
_SPECIFIC = frozenset().union(*FIELDS.values())


def field_refusals(entry_type: str, sent: Mapping[str, object]) -> list[str]:
    """Why each sent value cannot be stored on this kind of entry. Null and
    false say the entry has no such thing, which is true, so they pass."""
    has = FIELDS[EntryType(entry_type)]
    return [
        f"A {entry_type} entry has no {name}."
        for name, value in sent.items()
        if name in _SPECIFIC and name not in has and value is not None and value is not False
    ]


def missing_fields(entry_type: str, values: Mapping[str, object]) -> list[str]:
    return [
        f"A {entry_type} entry needs {name}."
        for name in REQUIRED[EntryType(entry_type)]
        if values.get(name) is None
    ]


def fixed_flags(entry_type: str) -> dict[str, bool]:
    """The `has_*` of an entry that is not transport: no ticks, and a booking
    code on a sleep only."""
    return {flag: flag == "has_booking_code" and entry_type == EntryType.LODGING for flag in FLAGS}
