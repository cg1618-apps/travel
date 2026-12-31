"""A trip, its days when it is 多日, and its entries (legs)."""

from datetime import date, datetime, timedelta

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    select,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.constants import (
    MAX_UTC_OFFSET,
    MIN_UTC_OFFSET,
    EntryType,
    Leg,
    MealType,
    RideType,
    TicketStatus,
    TransportType,
    TripShape,
    Visibility,
)
from app.database import Base
from app.models.base import KindMixin, TimestampMixin, in_clause, kind_constraints


def _default_transport_type(context) -> str | None:
    """`other` for transport, nothing for any other entry, which has none."""
    entry_type = context.get_current_parameters().get("entry_type")
    return TransportType.OTHER if entry_type in (None, EntryType.TRANSPORT) else None


def _leg_order():
    """The order entries read in: by day and place in the day on a multi-day
    trip; otherwise by departure, undated last, then creation. The day columns
    are all null on a trip without days, so one order serves both."""
    day_position = (
        select(TripDay.position)
        .where(TripDay.id == TripLeg.day_id)
        .correlate(TripLeg)
        .scalar_subquery()
    )
    return (
        day_position.asc().nulls_last(),
        TripLeg.position.asc().nulls_last(),
        TripLeg.departs_at.asc().nulls_last(),
        TripLeg.id,
    )


class Trip(Base, TimestampMixin, KindMixin):
    __tablename__ = "trip"
    __table_args__ = (
        CheckConstraint(in_clause("visibility", Visibility), name="ck_trip_visibility"),
        CheckConstraint(in_clause("ticket_status", TicketStatus), name="ck_trip_ticket_status"),
        CheckConstraint(in_clause("shape", TripShape), name="ck_trip_shape"),
        CheckConstraint(
            "(shape = 'multi_day') = (start_date IS NOT NULL)",
            name="ck_trip_start_date_iff_multi_day",
        ),
        *kind_constraints("trip"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    #: The trip's overall 備註, one-way or round trip, so nothing moves when
    #: `shape` changes. Each section's own remark is its own column.
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    # `archive_note` is 保存備註, the remark written afterwards, kept apart
    # from the planning `notes`. Which shelf the trip is on is `kind`/`usage`.
    archive_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    # A single trip is the thing expected to be shared. Nothing reads this yet,
    # as with `PackingList.visibility`: the column is carried now so that the
    # checks, when they come, have something to check.
    visibility: Mapped[str] = mapped_column(
        String, nullable=False, default=Visibility.PRIVATE, server_default=Visibility.PRIVATE
    )

    # 已準備完成: the owner's mark that the trip is ready. Only a ready trip can
    # be marked, and a write that makes it not ready clears it in the same
    # transaction - see `app.services.domain.trip`. Independent of `kind` and
    # `usage` on purpose - see
    # docs/notes/decisions/2026-11-04-done-is-a-gated-flag.md.
    done: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )

    #: 未買票 / 無需買票 / 已買票. Only `not_bought` keeps the trip from ready.
    ticket_status: Mapped[str] = mapped_column(
        String,
        nullable=False,
        default=TicketStatus.NOT_BOUGHT,
        server_default=TicketStatus.NOT_BOUGHT,
    )

    #: 單程, 來回 or 多日. A round trip shows its entries in two sections, 去程
    #: and 回程, each with a title and a remark, under the trip's overall `notes`;
    #: a multi-day trip shows them in `days`.
    shape: Mapped[str] = mapped_column(
        String, nullable=False, default=TripShape.ONE_WAY, server_default=TripShape.ONE_WAY
    )
    #: Day 1's date, a Taipei calendar day. Set exactly on a multi-day trip.
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    #: Round trips only: any other shape clears them (`domain.trip.apply_shape`).
    outbound_title: Mapped[str | None] = mapped_column(String, nullable=True)
    outbound_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    return_title: Mapped[str | None] = mapped_column(String, nullable=True)
    return_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    #: 連結, under the overall 備註.
    links = relationship(
        "TripLink",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="TripLink.position",
    )

    #: Empty unless the trip is multi-day.
    days = relationship(
        "TripDay",
        back_populates="trip",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="TripDay.position",
    )

    #: The trip's entries, without their backups or attached meals: readiness,
    #: dates, the dashboard and the sheet all read this, and neither counts for
    #: any of them. They hang off their entry, as `TripLeg.backups` and `.meals`.
    legs = relationship(
        "TripLeg",
        primaryjoin="and_(Trip.id == TripLeg.trip_id, TripLeg.backup_of_id.is_(None), "
        "TripLeg.attached_to_id.is_(None))",
        back_populates="trip",
        cascade="all, delete-orphan",
        passive_deletes=True,
        # Deferred, because TripLeg is declared below.
        order_by=lambda: _leg_order(),
    )

    @property
    def ready(self) -> bool:
        """Whether `done` may be set. The rule is `domain.trip.is_ready`'s."""
        from app.services.domain.trip import is_ready  # the domain imports the models

        return is_ready(self)


class TripDay(Base, TimestampMixin):
    """One day of a multi-day trip. Its date is not stored: it is the trip's
    `start_date` plus `position`, so the days of a trip are always consecutive."""

    __tablename__ = "trip_day"

    id: Mapped[int] = mapped_column(primary_key=True)
    trip_id: Mapped[int] = mapped_column(
        ForeignKey("trip.id", ondelete="CASCADE", name="fk_trip_day_trip"),
        nullable=False,
        index=True,
    )
    #: 0-based and contiguous: the date depends on it.
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str | None] = mapped_column(String, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    trip = relationship("Trip", back_populates="days")

    @property
    def date(self) -> date:
        return self.trip.start_date + timedelta(days=self.position)


class TripLeg(Base, TimestampMixin):
    """One entry of a trip: transport (一段, the sheet's This time row), or on a
    multi-day trip also a spot, a meal or a sleep. The table and the API paths keep the
    older name, leg."""

    __tablename__ = "trip_leg"
    __table_args__ = (
        # Both times are optional. When both are set, arriving at the moment of
        # departure is allowed: the server fills `arrives_at` from
        # `departs_at` when only the departure is known.
        CheckConstraint(
            "departs_at IS NULL OR arrives_at IS NULL OR arrives_at >= departs_at",
            name="ck_trip_leg_arrives_not_before_departs",
        ),
        CheckConstraint(
            in_clause("transport_type", TransportType), name="ck_trip_leg_transport_type"
        ),
        CheckConstraint(
            in_clause("ride_type", RideType, nullable=True), name="ck_trip_leg_ride_type"
        ),
        CheckConstraint(in_clause("section", Leg, nullable=True), name="ck_trip_leg_section"),
        # A backup sits wherever its entry sits, and a list is packed for the
        # journey actually planned, so a backup has neither of its own.
        CheckConstraint(
            "backup_of_id IS NULL OR (section IS NULL AND packing_list_id IS NULL)",
            name="ck_trip_leg_backup_has_no_section_or_list",
        ),
        CheckConstraint(in_clause("entry_type", EntryType), name="ck_trip_leg_entry_type"),
        CheckConstraint(
            "(entry_type = 'transport' AND from_place IS NOT NULL AND to_place IS NOT NULL "
            "AND transport_type IS NOT NULL AND place IS NULL AND companions IS NULL) OR "
            "(entry_type <> 'transport' AND from_place IS NULL AND to_place IS NULL "
            "AND transport_type IS NULL AND place IS NOT NULL)",
            name="ck_trip_leg_places_fit_entry_type",
        ),
        CheckConstraint(
            "entry_type = 'lodging' OR (room_type IS NULL AND room_number IS NULL)",
            name="ck_trip_leg_room_only_on_lodging",
        ),
        CheckConstraint(
            "entry_type NOT IN ('spot', 'meal') OR (price IS NULL AND booking_code IS NULL)",
            name="ck_trip_leg_spot_has_no_booking",
        ),
        CheckConstraint(
            "entry_type IN ('spot', 'meal') OR content IS NULL",
            name="ck_trip_leg_content_only_on_spot_or_meal",
        ),
        CheckConstraint(
            "(day_id IS NULL) = (position IS NULL)", name="ck_trip_leg_position_iff_day"
        ),
        CheckConstraint(
            "day_id IS NULL OR section IS NULL", name="ck_trip_leg_day_has_no_section"
        ),
        CheckConstraint(
            "backup_of_id IS NULL OR day_id IS NULL", name="ck_trip_leg_backup_has_no_day"
        ),
        CheckConstraint(
            in_clause("meal_type", MealType, nullable=True), name="ck_trip_leg_meal_type"
        ),
        CheckConstraint(
            "entry_type = 'meal' OR (meal_type IS NULL AND location IS NULL)",
            name="ck_trip_leg_meal_fields_only_on_meal",
        ),
        # An attached meal is wherever its entry is, so it has no place of its own.
        CheckConstraint(
            "attached_to_id IS NULL OR (entry_type = 'meal' AND backup_of_id IS NULL "
            "AND day_id IS NULL AND section IS NULL)",
            name="ck_trip_leg_attached_is_a_placeless_meal",
        ),
        CheckConstraint(
            "NOT flexible_time OR (departs_at IS NULL AND arrives_at IS NULL)",
            name="ck_trip_leg_flexible_has_no_time",
        ),
        CheckConstraint(
            " AND ".join(
                f"({column} IS NULL OR {column} BETWEEN {MIN_UTC_OFFSET} AND {MAX_UTC_OFFSET})"
                for column in ("departs_utc_offset", "arrives_utc_offset")
            ),
            name="ck_trip_leg_utc_offsets",
        ),
        # One leg per list: a list is packed for one journey.
        UniqueConstraint("packing_list_id", name="uq_trip_leg_packing_list_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    trip_id: Mapped[int] = mapped_column(
        ForeignKey("trip.id", ondelete="CASCADE", name="fk_trip_leg_trip"),
        nullable=False,
        index=True,
    )
    #: Set on a 備案: the entry this one stands in for. One level only - the
    #: router refuses a backup of a backup. CASCADE: a backup means nothing
    #: without its entry.
    backup_of_id: Mapped[int | None] = mapped_column(
        ForeignKey("trip_leg.id", ondelete="CASCADE", name="fk_trip_leg_backup_of"),
        nullable=True,
        index=True,
    )
    #: Set on a meal inside a transport, a spot or a sleep. Deferred, because the
    #: entry may be the newer row and a restore inserts by id.
    attached_to_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "trip_leg.id",
            ondelete="CASCADE",
            name="fk_trip_leg_attached_to",
            deferrable=True,
            initially="DEFERRED",
        ),
        nullable=True,
        index=True,
    )
    #: 交通, 景點, 用餐 or 住宿. Fixed once created.
    entry_type: Mapped[str] = mapped_column(
        String, nullable=False, default=EntryType.TRANSPORT, server_default=EntryType.TRANSPORT
    )
    #: The day it is on, on a multi-day trip; null on any other trip and on a
    #: backup, which sits under its entry.
    day_id: Mapped[int | None] = mapped_column(
        ForeignKey("trip_day.id", ondelete="CASCADE", name="fk_trip_leg_day"),
        nullable=True,
        index=True,
    )
    #: Its place in the day. Set exactly when `day_id` is.
    position: Mapped[int | None] = mapped_column(Integer, nullable=True)
    #: Transport goes between two places; anything else has one name, `place`:
    #: a spot's or a sleep's 地點, a meal's 標題.
    from_place: Mapped[str | None] = mapped_column(String, nullable=True)
    to_place: Mapped[str | None] = mapped_column(String, nullable=True)
    place: Mapped[str | None] = mapped_column(String, nullable=True)
    #: A meal's 地點 and 類型.
    location: Mapped[str | None] = mapped_column(String, nullable=True)
    meal_type: Mapped[str | None] = mapped_column(String, nullable=True)
    #: 內容, what is done or eaten there. Spots and meals only.
    content: Mapped[str | None] = mapped_column(Text, nullable=True)
    #: 同行, free text. Anything but transport.
    companions: Mapped[str | None] = mapped_column(String, nullable=True)
    #: 房型 and 房號. Sleeps only.
    room_type: Mapped[str | None] = mapped_column(String, nullable=True)
    room_number: Mapped[str | None] = mapped_column(String, nullable=True)
    #: The start and end, whatever the entry is: departure and arrival,
    #: a visit's hours, check-in and check-out.
    departs_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    arrives_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    #: The UTC offset each time is written in, in minutes; null is Taiwan's.
    #: The times themselves are instants, so this moves nothing.
    departs_utc_offset: Mapped[int | None] = mapped_column(Integer, nullable=True)
    arrives_utc_offset: Mapped[int | None] = mapped_column(Integer, nullable=True)
    #: 彈性時間: left open on purpose, where no time at all is 未定時間.
    flexible_time: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    #: 高鐵, 火車, ... What the entry shows is `LEG_TYPES[transport_type]` in
    #: `app.services.domain.leg_types`.
    transport_type: Mapped[str | None] = mapped_column(
        String, nullable=True, default=_default_transport_type
    )
    #: 方向, free text.
    direction: Mapped[str | None] = mapped_column(String, nullable=True)
    #: 乘車類型 (car) or 類型 (bike). The CHECK is over the union; which value
    #: belongs to which type is the router's to refuse.
    ride_type: Mapped[str | None] = mapped_column(String, nullable=True)
    #: 去程 or 回程 on a round trip; null on any other.
    section: Mapped[str | None] = mapped_column(String, nullable=True)
    service: Mapped[str | None] = mapped_column(String, nullable=True)
    # Text: an identifier, not a quantity.
    service_number: Mapped[str | None] = mapped_column(String, nullable=True)
    seat: Mapped[str | None] = mapped_column(String, nullable=True)
    price: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ticket_type: Mapped[str | None] = mapped_column(String, nullable=True)
    # Steps in order, recorded separately: paying without having collected the
    # ticket is a real state.
    booked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    collected: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    booking_code: Mapped[str | None] = mapped_column(String, nullable=True)
    # Whether this entry shows each label, and the code, at all. Constrained by
    # its type: a fixed one is always true, an absent one always false. True by
    # default because `other`, the default type, has every one optional and on.
    has_booked: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    has_paid: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    has_collected: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    has_booking_code: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    # SET NULL: deleting the packing list must not delete a booking.
    packing_list_id: Mapped[int | None] = mapped_column(
        ForeignKey("packing_list.id", ondelete="SET NULL", name="fk_trip_leg_packing_list"),
        nullable=True,
    )

    trip = relationship("Trip", back_populates="legs")
    day = relationship("TripDay")
    packing_list = relationship("PackingList", back_populates="trip_leg")
    #: 連結, under 備註. They belong to the option, so a promotion swaps them.
    links = relationship(
        "TripLegLink",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="TripLegLink.position",
    )
    backups = relationship(
        "TripLeg",
        foreign_keys="TripLeg.backup_of_id",
        cascade="all",
        passive_deletes=True,
        # By departure, undated last. A lambda because TripLeg is still being
        # declared.
        order_by=lambda: (TripLeg.departs_at.asc().nulls_last(), TripLeg.id),
    )

    @property
    def packing_list_name(self) -> str | None:
        return self.packing_list.name if self.packing_list else None
    #: The meals attached to this entry, in time order, untimed last.
    meals = relationship(
        "TripLeg",
        foreign_keys="TripLeg.attached_to_id",
        back_populates="attached_to",
        cascade="all",
        passive_deletes=True,
        order_by=lambda: (TripLeg.departs_at.asc().nulls_last(), TripLeg.id),
    )
    attached_to = relationship(
        "TripLeg",
        foreign_keys="TripLeg.attached_to_id",
        remote_side="TripLeg.id",
        back_populates="meals",
    )

    @property
    def on_day(self) -> TripDay | None:
        """The day it is on, an attached meal's being its entry's; None off a
        multi-day trip and on a backup."""
        return self.attached_to.day if self.attached_to is not None else self.day
