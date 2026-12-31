"""Trips and their legs, going in and coming out."""

from datetime import date, datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.constants import (
    MAX_UTC_OFFSET,
    MIN_UTC_OFFSET,
    EntryType,
    Kind,
    Leg,
    MealType,
    RideType,
    TicketStatus,
    TransportType,
    TripShape,
    Usage,
)
from app.schemas.base import NonNullableUpdate, NoteLinkFields, NoteLinkResponse
from app.services.domain.entry_types import field_refusals, fixed_flags, missing_fields
from app.services.domain.leg_types import FLAGS, default_flags, flag_refusals, ride_type_refusal
from app.services.domain.trip_days import MAX_DAYS

ARRIVAL_BEFORE_DEPARTURE = "arrives_at must not be before departs_at"
FLEXIBLE_WITH_A_TIME = "An entry with flexible_time has no departs_at or arrives_at."


def fill_arrival(departs: datetime | None, arrives: datetime | None) -> datetime | None:
    """The arrival as stored: the departure when only the departure is known."""
    return departs if arrives is None and departs is not None else arrives


def arrival_refusal(departs: datetime | None, arrives: datetime | None) -> str | None:
    if departs is not None and arrives is not None and arrives < departs:
        return ARRIVAL_BEFORE_DEPARTURE
    return None


def flexible_refusal(flexible: bool, departs: datetime | None, arrives: datetime | None) -> str | None:
    if flexible and (departs is not None or arrives is not None):
        return FLEXIBLE_WITH_A_TIME
    return None


class TripLegFields(BaseModel):
    """What a leg holds besides its switches, shared by create and response."""

    #: 交通, 景點, 用餐 or 住宿; `entry_types` says which fields each has.
    entry_type: EntryType = EntryType.TRANSPORT
    from_place: str | None = Field(default=None, min_length=1)
    to_place: str | None = Field(default=None, min_length=1)
    place: str | None = Field(default=None, min_length=1)
    #: A meal's 地點 and 類型; its 標題 is `place`.
    location: str | None = None
    meal_type: MealType | None = None
    #: 內容, on a spot or a meal.
    content: str | None = None
    companions: str | None = None
    room_type: str | None = None
    room_number: str | None = None
    #: Set on every entry of a multi-day trip but an attached meal, and on no other.
    day_id: int | None = None
    #: On a meal: the transport, spot or sleep of the same trip it is part of.
    attached_to_id: int | None = None
    departs_at: AwareDatetime | None = None
    arrives_at: AwareDatetime | None = None
    #: Minutes from UTC each time is written in; null is Taiwan's +480.
    departs_utc_offset: int | None = Field(default=None, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET)
    arrives_utc_offset: int | None = Field(default=None, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET)
    #: 彈性時間. Never with a time.
    flexible_time: bool = False
    #: `other` when left out of a transport entry; null on any other.
    transport_type: TransportType | None = None
    direction: str | None = None
    ride_type: RideType | None = None
    #: 去程 / 回程. The router stores null on any
    #: trip but a round one, and 去程 for a
    #: round-trip leg sent without one.
    section: Leg | None = None
    service: str | None = None
    service_number: str | None = None
    seat: str | None = None
    price: int | None = Field(default=None, ge=0)
    ticket_type: str | None = None
    booked: bool = False
    paid: bool = False
    collected: bool = False
    booking_code: str | None = None
    notes: str | None = None
    links: list[NoteLinkFields] = []
    packing_list_id: int | None = None


class TripLegCreate(TripLegFields):
    """A new leg, whose fields must fit its `entry_type`. A `has_*` left out takes the type's default
    (`leg_types.default_flags`); one the type cannot have is a 422, as is a
    `ride_type` that is not the type's."""

    has_booked: bool | None = None
    has_paid: bool | None = None
    has_collected: bool | None = None
    has_booking_code: bool | None = None
    #: The entry of the same day to go after; the end of the day when left out.
    after_id: int | None = None

    @model_validator(mode="after")
    def _times_and_type(self):
        transport = self.entry_type == EntryType.TRANSPORT
        if transport:
            if self.arrives_at is None:
                self.arrives_utc_offset = self.departs_utc_offset
            self.arrives_at = fill_arrival(self.departs_at, self.arrives_at)
            self.transport_type = self.transport_type or TransportType.OTHER
        values = self.model_dump()
        refusals = missing_fields(self.entry_type, values) + field_refusals(self.entry_type, values)
        if refusals:
            raise ValueError(" ".join(refusals))
        refusal = arrival_refusal(self.departs_at, self.arrives_at) or flexible_refusal(
            self.flexible_time, self.departs_at, self.arrives_at
        )
        if refusal:
            raise ValueError(refusal)
        if not transport:
            for flag, value in fixed_flags(self.entry_type).items():
                setattr(self, flag, value)
            return self
        sent = {flag: getattr(self, flag) for flag in FLAGS if getattr(self, flag) is not None}
        refusals = flag_refusals(self.transport_type, sent)
        ride = ride_type_refusal(self.transport_type, self.ride_type)
        if ride:
            refusals.append(ride)
        if refusals:
            raise ValueError(" ".join(refusals))
        for flag, value in default_flags(self.transport_type).items():
            if getattr(self, flag) is None:
                setattr(self, flag, value)
        return self


class TripLegUpdate(NonNullableUpdate):
    """All optional. The times, the switches and the ride type are checked by
    the router against the leg as it will be, because one field alone cannot
    be judged."""

    non_nullable = (
        "entry_type",
        "day_id",
        "from_place",
        "to_place",
        "place",
        "transport_type",
        "flexible_time",
        "booked",
        "paid",
        "collected",
        "links",
        *FLAGS,
    )

    #: Refused unless it is what the entry already is.
    entry_type: EntryType | None = None
    #: Moves the entry to another day of its trip, its times with it.
    day_id: int | None = None
    #: Attaches a meal, its times unmoved; null gives it back a day of its own.
    attached_to_id: int | None = None
    from_place: str | None = Field(default=None, min_length=1)
    to_place: str | None = Field(default=None, min_length=1)
    place: str | None = Field(default=None, min_length=1)
    location: str | None = None
    meal_type: MealType | None = None
    content: str | None = None
    companions: str | None = None
    room_type: str | None = None
    room_number: str | None = None
    departs_at: AwareDatetime | None = None
    arrives_at: AwareDatetime | None = None
    departs_utc_offset: int | None = Field(default=None, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET)
    arrives_utc_offset: int | None = Field(default=None, ge=MIN_UTC_OFFSET, le=MAX_UTC_OFFSET)
    #: Setting a time clears it, unless it is sent too.
    flexible_time: bool | None = None
    transport_type: TransportType | None = None
    direction: str | None = None
    ride_type: RideType | None = None
    section: Leg | None = None
    service: str | None = None
    service_number: str | None = None
    seat: str | None = None
    price: int | None = Field(default=None, ge=0)
    ticket_type: str | None = None
    booked: bool | None = None
    paid: bool | None = None
    collected: bool | None = None
    booking_code: str | None = None
    has_booked: bool | None = None
    has_paid: bool | None = None
    has_collected: bool | None = None
    has_booking_code: bool | None = None
    notes: str | None = None
    #: Replaces the whole list; its order is the links' order.
    links: list[NoteLinkFields] | None = None
    packing_list_id: int | None = None


class TripBackupResponse(TripLegFields):
    """A 備案, which is an entry with no backups of its own."""

    model_config = ConfigDict(from_attributes=True)
    id: int
    trip_id: int
    #: The entry this one is a 備案 of; null on an ordinary entry.
    backup_of_id: int | None = None
    #: The entry's place in its day; null off a multi-day trip.
    position: int | None = None
    links: list[NoteLinkResponse] = []
    has_booked: bool
    has_paid: bool
    has_collected: bool
    has_booking_code: bool


class TripMealResponse(TripBackupResponse):
    """A meal attached to an entry: an entry with no meals of its own."""

    packing_list_name: str | None = None
    #: In departure order, undated last. Never counted in `Trip.ready`.
    backups: list[TripBackupResponse] = []


class TripLegResponse(TripMealResponse):
    #: The meals attached to it, in departure order, undated last.
    meals: list[TripMealResponse] = []


class TripDayFields(BaseModel):
    title: str | None = None
    notes: str | None = None


class TripDayCreate(TripDayFields):
    #: The day to go after; the end of the trip when left out.
    after_id: int | None = None


class TripDayUpdate(TripDayFields):
    pass


class TripDayResponse(TripDayFields):
    model_config = ConfigDict(from_attributes=True)
    id: int
    position: int
    #: The trip's `start_date` plus `position`.
    date: date


class TripBase(BaseModel):
    name: str = Field(min_length=1)
    notes: str | None = None


class TripUpdate(NonNullableUpdate):
    # The two `_confirmed` are plain bools, so pydantic already refuses null for them.
    non_nullable = ("name", "kind", "usage", "done", "ticket_status", "shape", "start_date", "links")

    name: str | None = Field(default=None, min_length=1)
    #: The trip's overall 備註, one-way or round trip.
    notes: str | None = None
    #: Replaces the whole list; its order is the links' order.
    links: list[NoteLinkFields] | None = None
    archive_note: str | None = None
    #: 已準備完成. `true` is refused unless the trip is ready. Independent of
    #: `kind` and `usage`: setting it moves no shelf.
    done: bool | None = None
    ticket_status: TicketStatus | None = None
    #: 單程, 來回 or 多日. The entries, titles and remarks move to where the new
    #: shape keeps them.
    shape: TripShape | None = None
    #: Acknowledges that the new shape may have nowhere for some of them, and
    #: deletes those. Without it such a change is a 409 saying what would go.
    shape_confirmed: bool = False
    #: Day 1 of a multi-day trip. Moving it moves every entry's times.
    start_date: date | None = None
    outbound_title: str | None = None
    outbound_notes: str | None = None
    return_title: str | None = None
    return_notes: str | None = None
    #: 保存 or 取消保存. A template is made by creating one.
    kind: Literal["saved", "free"] | None = None
    usage: Usage | None = None
    #: Acknowledges that 過去使用 may drop the oldest 自動保存 trip.
    evict_confirmed: bool = False


class TripResponse(TripBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: Kind
    usage: Usage | None
    auto_saved_at: datetime | None
    archive_note: str | None = None
    done: bool = False
    #: Whether `done` may be set: tickets settled and every shown label ticked.
    ready: bool = False
    ticket_status: TicketStatus = TicketStatus.NOT_BOUGHT
    shape: TripShape = TripShape.ONE_WAY
    start_date: date | None = None
    outbound_title: str | None = None
    outbound_notes: str | None = None
    return_title: str | None = None
    return_notes: str | None = None
    created_at: datetime
    links: list[NoteLinkResponse] = []
    #: Empty unless the trip is multi-day.
    days: list[TripDayResponse] = []
    #: In reading order: by day and position, or by departure without days.
    legs: list[TripLegResponse] = []


class TripCreate(TripBase):
    """`kind` is 一般 or 範本 - nothing is created saved. `copy_from_id` copies
    another trip, of any kind; `start_date` is the Taipei day its first leg
    moves to, required when that trip has dated legs or days. A new 多日 trip
    needs `start_date` too, and starts with `day_count` empty days. `shape` and
    `day_count` are the source's own on a copy."""

    kind: Literal["free", "template"] = "free"
    copy_from_id: int | None = None
    start_date: date | None = None
    shape: TripShape = TripShape.ONE_WAY
    day_count: int = Field(default=1, ge=1, le=MAX_DAYS)


class TripIndex(BaseModel):
    """The same four shelves as packing lists, plus what 過去使用 would drop."""

    #: 一般 trips that are not 過去使用. Every shelf but 自動保存 is newest
    #: `created_at` first, then highest `id`.
    free: list[TripResponse]
    #: 自動保存: newest `auto_saved_at` first.
    auto_saved: list[TripResponse]
    saved: list[TripResponse]
    templates: list[TripResponse]
    #: The trip the next 過去使用 would drop, or empty when there is room.
    evict_next: list[TripResponse]


class TripIds(BaseModel):
    ids: list[int]


class WholeOrder(BaseModel):
    """Every day of a trip, or every entry of a day, once, in order."""

    ids: list[int]


class UnlinkedLeg(BaseModel):
    """A source leg whose packing list the copy did not carry."""

    from_place: str | None
    to_place: str | None
    #: Instead of the two above, on anything but transport.
    place: str | None
    packing_list_name: str


class TripCreated(TripResponse):
    unlinked_from: list[UnlinkedLeg] = []
