"""Trips and their legs, the four shelves they sit on, and the 自動保存 queue.

Which moves between kinds are allowed and what fills or drops a 自動保存 slot
live in `app.services.domain.auto_save`; this router only translates its
refusals into 422 and 409.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
from types import SimpleNamespace

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.constants import EntryType, Kind, LabelKind, TripShape, Usage
from app.database import get_db
from app.models import PackingList, Trip, TripDay, TripLeg, TripLegLink, TripLink
from app.models.link import link_rows
from app.schemas.trip import (
    TripBackupResponse,
    TripCreate,
    TripCreated,
    TripDayCreate,
    TripDayUpdate,
    TripIds,
    TripIndex,
    TripLegCreate,
    TripLegResponse,
    TripLegUpdate,
    TripResponse,
    TripUpdate,
    WholeOrder,
    arrival_refusal,
    fill_arrival,
    flexible_refusal,
)
from app.services.domain.auto_save import (
    AUTO_SAVE_LIMIT,
    AutoSaveFull,
    KindRefused,
    apply_kind,
    evict_next,
)
from app.services.domain.dashboard import soonest_first
from app.services.domain.entry_types import field_refusals
from app.services.domain.labels import remember_label
from app.services.domain.leg_types import (
    FLAGS,
    default_flags,
    flag_refusals,
    ride_type_refusal,
)
from app.services.domain.ordering import OrderRefused, apply_order, check_order
from app.services.domain.trip import (
    ShapeUnconfirmed,
    apply_shape,
    copy_legs,
    is_ready,
    needs_start_date,
    not_ready_message,
    promote_backup,
    section_in,
    settle_done,
)
from app.services.domain.trip_days import (
    DayRefused,
    arrange_days,
    check_day_count,
    detach,
    entries_of,
    in_time_order,
    move_start,
    put_in_day,
    shift_entries,
    time_refusal,
)

router = APIRouter(tags=["Trips"])

TRIP_NOT_FOUND = "Trip not found."
LEG_NOT_FOUND = "Trip leg not found."
LIST_NOT_FOUND = "Packing list not found."
LIST_ALREADY_LINKED = "That packing list is already linked to another leg."
COPY_SOURCE_NOT_FOUND = "Trip to copy from not found."
START_DATE_REQUIRED = "start_date is required to copy a trip with legs."
BACKUP_OF_A_BACKUP = "A backup cannot have backups of its own."
BACKUP_WITH_A_LIST = "A backup cannot link a packing list."
ONLY_A_BACKUP = "Only a backup can become the main entry."
BACKUP_OF_ANOTHER_TYPE = "A backup must be the same entry_type as its entry."
BACKUP_WITH_A_DAY = "A backup is on its entry's day and has no day_id of its own."
DAY_NOT_FOUND = "Trip day not found."
DAY_REQUIRED = "day_id is required on a multi-day trip."
DAY_NOT_ON_TRIP = "That day is not on this trip."
NO_DAYS = "Only a multi-day trip has days, spots, meals and sleeps."
NO_START_DATE = "Only a multi-day trip has a start_date."
NEW_NEEDS_START_DATE = "start_date is required for a multi-day trip."
ENTRY_TYPE_FIXED = "An entry's entry_type cannot change."
AFTER_NOT_ON_DAY = "after_id must be an entry on the same day."
AFTER_NOT_ON_TRIP = "after_id must be a day of this trip."
OUT_OF_TIME_ORDER = "The order puts timed entries out of time order."
ONLY_A_MEAL_ATTACHES = "Only a meal can be attached to another entry."
ATTACH_TARGET = "attached_to_id must be a transport, spot or sleep of the same trip."
ATTACHED_WITH_A_DAY = "An attached meal is on its entry's day and has no day_id or after_id."
NOWHERE_TO_DETACH = "Only a multi-day trip has a day for a meal of its own."
TIME_FIELDS = ("departs_at", "arrives_at", "departs_utc_offset", "arrives_utc_offset")
SECTION_TEXTS = ("outbound_title", "outbound_notes", "return_title", "return_notes")


def _trips_query():
    legs = selectinload(Trip.legs)
    return select(Trip).options(
        selectinload(Trip.links),
        selectinload(Trip.days),
        legs.selectinload(TripLeg.packing_list),
        legs.selectinload(TripLeg.links),
        legs.selectinload(TripLeg.backups).selectinload(TripLeg.links),
        legs.selectinload(TripLeg.meals).options(
            selectinload(TripLeg.packing_list),
            selectinload(TripLeg.links),
            selectinload(TripLeg.backups).selectinload(TripLeg.links),
        ),
    )


def _get_trip(db: Session, trip_id: int) -> Trip:
    trip = db.scalars(_trips_query().where(Trip.id == trip_id)).first()
    if trip is None:
        raise HTTPException(status_code=404, detail=TRIP_NOT_FOUND)
    return trip


def _get_leg(db: Session, leg_id: int) -> TripLeg:
    leg = db.get(TripLeg, leg_id)
    if leg is None:
        raise HTTPException(status_code=404, detail=LEG_NOT_FOUND)
    return leg


def _unprocessable(detail: str) -> HTTPException:
    return HTTPException(status_code=422, detail=detail)


def _day_of(trip: Trip, day_id: int | None) -> TripDay | None:
    """The day an entry of this trip goes on: one of its own on a multi-day
    trip, none on any other."""
    if trip.shape != TripShape.MULTI_DAY:
        if day_id is not None:
            raise _unprocessable(NO_DAYS)
        return None
    if day_id is None:
        raise _unprocessable(DAY_REQUIRED)
    for day in trip.days:
        if day.id == day_id:
            return day
    raise _unprocessable(DAY_NOT_ON_TRIP)


def _entry_to_attach_to(db: Session, trip_id: int, entry_type: str, attached_to_id: int) -> TripLeg:
    """The entry a meal goes in. One level: a meal or a backup holds none."""
    if entry_type != EntryType.MEAL:
        raise _unprocessable(ONLY_A_MEAL_ATTACHES)
    entry = db.get(TripLeg, attached_to_id)
    if (
        entry is None
        or entry.trip_id != trip_id
        or entry.entry_type == EntryType.MEAL
        or entry.backup_of_id is not None
    ):
        raise _unprocessable(ATTACH_TARGET)
    return entry


def _index_after(rows: list, after_id: int | None, refusal: str) -> int | None:
    """One past the row `after_id` names; None, the end, when it names none."""
    if after_id is None:
        return None
    for index, row in enumerate(rows):
        if row.id == after_id:
            return index + 1
    raise _unprocessable(refusal)


def _check_link(db: Session, packing_list_id: int | None, *, excluding: int | None = None) -> None:
    """404 for a list that does not exist, 409 for one another leg already holds.

    The check gives the refusal its message; the unique constraint is what holds
    under a race, and `_commit` turns that into the same 409. `excluding` is the
    leg being edited, so keeping its own link is not a collision with itself.
    """
    if packing_list_id is None:
        return
    if db.get(PackingList, packing_list_id) is None:
        raise HTTPException(status_code=404, detail=LIST_NOT_FOUND)
    query = select(TripLeg.id).where(TripLeg.packing_list_id == packing_list_id)
    if excluding is not None:
        query = query.where(TripLeg.id != excluding)
    if db.execute(query).first() is not None:
        raise HTTPException(status_code=409, detail=LIST_ALREADY_LINKED)


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail=LIST_ALREADY_LINKED) from None


def _refusal(slot: list[Trip]) -> str:
    """A plain string naming what would go; the ids come from `evict_next`."""
    names = " and ".join(f'"{trip.name}"' for trip in slot)
    return (
        f"Auto-save already holds {AUTO_SAVE_LIMIT[Trip]} trips. Marking this one "
        f"past would delete {names}, the oldest. Save it first if you want to keep "
        f"it, or confirm to replace it."
    )


def _responses(trips) -> list[TripResponse]:
    return [TripResponse.model_validate(trip) for trip in trips]


# --- trips ------------------------------------------------------------------


@router.get("/api/trips", response_model=TripIndex)
def list_trips(db: Session = Depends(get_db)):
    # Newest created first, 一般 by start before that, as packing lists are. Every trip is on
    # exactly one shelf: `kind` is one value, and 自動保存 is the 一般 trips
    # whose usage is past.
    trips = db.scalars(_trips_query().order_by(Trip.created_at.desc(), Trip.id.desc())).all()
    auto_saved = sorted(
        (trip for trip in trips if trip.kind == Kind.FREE and trip.usage == Usage.PAST),
        key=lambda trip: (trip.auto_saved_at, trip.id),
        reverse=True,
    )
    return TripIndex(
        free=_responses(
            soonest_first(t for t in trips if t.kind == Kind.FREE and t.usage != Usage.PAST)
        ),
        auto_saved=_responses(auto_saved),
        saved=_responses(t for t in trips if t.kind == Kind.SAVED),
        templates=_responses(t for t in trips if t.kind == Kind.TEMPLATE),
        evict_next=_responses(evict_next(db, Trip)),
    )


@router.post("/api/trips/bulk-delete", status_code=204)
def bulk_delete_trips(payload: TripIds, db: Session = Depends(get_db)):
    """All or nothing: one missing id refuses the whole request.

    Legs go by cascade; a linked packing list is kept and unlinked, as on any
    trip delete.
    """
    ids = set(payload.ids)
    trips = db.scalars(select(Trip).where(Trip.id.in_(ids))).all() if ids else []
    if len(trips) != len(ids):
        raise HTTPException(status_code=404, detail=TRIP_NOT_FOUND)
    for trip in trips:
        db.delete(trip)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/api/trips", response_model=TripCreated, status_code=201)
def create_trip(payload: TripCreate, db: Session = Depends(get_db)):
    source = None
    if payload.copy_from_id is not None:
        # Both refusals come before anything is written.
        source = db.scalars(_trips_query().where(Trip.id == payload.copy_from_id)).first()
        if source is None:
            raise HTTPException(status_code=404, detail=COPY_SOURCE_NOT_FOUND)
        if needs_start_date(source) and payload.start_date is None:
            raise HTTPException(status_code=422, detail=START_DATE_REQUIRED)

    elif payload.shape == TripShape.MULTI_DAY and payload.start_date is None:
        raise _unprocessable(NEW_NEEDS_START_DATE)

    trip = Trip(
        **payload.model_dump(exclude={"copy_from_id", "start_date", "shape", "day_count"}),
        shape=source.shape if source is not None else payload.shape,
    )
    if trip.shape == TripShape.MULTI_DAY:
        trip.start_date = payload.start_date
    if source is not None:
        if "notes" not in payload.model_fields_set:
            trip.notes = source.notes
        # The shape and its texts carry, so the copied legs' sections still mean something;
        # `ticket_status` and `done` are state and start over.
        trip.outbound_title = source.outbound_title
        trip.outbound_notes = source.outbound_notes
        trip.return_title = source.return_title
        trip.return_notes = source.return_notes
    elif trip.shape == TripShape.MULTI_DAY:
        trip.days = [TripDay(position=i) for i in range(payload.day_count)]
    db.add(trip)
    db.flush()

    unlinked = copy_legs(db, source, trip, payload.start_date) if source is not None else []
    db.commit()
    created = TripResponse.model_validate(_get_trip(db, trip.id))
    return TripCreated(**created.model_dump(), unlinked_from=unlinked)


@router.get("/api/trips/{trip_id}", response_model=TripResponse)
def read_trip(trip_id: int, db: Session = Depends(get_db)):
    return _get_trip(db, trip_id)


@router.patch("/api/trips/{trip_id}", response_model=TripResponse)
def update_trip(trip_id: int, payload: TripUpdate, db: Session = Depends(get_db)):
    trip = _get_trip(db, trip_id)
    changes = payload.model_dump(exclude_unset=True, exclude={"evict_confirmed", "shape_confirmed"})
    try:
        apply_kind(
            db, trip, changes, confirmed=payload.evict_confirmed, now=datetime.now(timezone.utc)
        )
    except KindRefused as refused:
        raise HTTPException(status_code=422, detail=str(refused)) from None
    except AutoSaveFull as full:
        raise HTTPException(status_code=409, detail=_refusal(full.slot)) from None
    start_date = changes.pop("start_date", None)
    # Before the shape, which moves or clears them.
    for name in SECTION_TEXTS:
        if name in changes:
            setattr(trip, name, changes.pop(name))
    if "shape" in changes:
        try:
            apply_shape(
                db, trip, changes.pop("shape"), start_date, confirmed=payload.shape_confirmed
            )
        except ShapeUnconfirmed as unconfirmed:
            db.rollback()
            raise HTTPException(status_code=409, detail=str(unconfirmed)) from None
        except DayRefused as refused:
            db.rollback()
            raise _unprocessable(str(refused)) from None
    if start_date is not None:
        if trip.shape != TripShape.MULTI_DAY:
            db.rollback()
            raise _unprocessable(NO_START_DATE)
        move_start(trip, start_date)
    if "links" in changes:
        trip.links = link_rows(TripLink, changes.pop("links"))
    done = changes.pop("done", None)
    for field, value in changes.items():
        setattr(trip, field, value)
    # Judged on the trip as this request leaves it, so a body that settles the
    # tickets and marks the trip done in one go is allowed.
    if done is True and not is_ready(trip):
        db.rollback()
        raise HTTPException(status_code=422, detail=not_ready_message(trip))
    if done is not None:
        trip.done = done
    settle_done(db, trip)
    db.commit()
    db.expire_all()
    return _get_trip(db, trip_id)


@router.delete("/api/trips/{trip_id}", status_code=204)
def delete_trip(trip_id: int, db: Session = Depends(get_db)):
    db.delete(_get_trip(db, trip_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- days ---------------------------------------------------------------------


def _get_day(db: Session, day_id: int) -> tuple[Trip, TripDay]:
    """The day, and its trip loaded whole: changing one day can move them all."""
    day = db.get(TripDay, day_id)
    if day is None:
        raise HTTPException(status_code=404, detail=DAY_NOT_FOUND)
    return _get_trip(db, day.trip_id), day


def _saved(db: Session, trip: Trip) -> Trip:
    """Commit, and read the trip back in its new order."""
    db.commit()
    db.expire_all()
    return _get_trip(db, trip.id)


@router.post("/api/trips/{trip_id}/days", response_model=TripResponse, status_code=201)
def create_day(trip_id: int, payload: TripDayCreate, db: Session = Depends(get_db)):
    """Answers with the whole trip, as the order writes do: every later day has
    a new date, and the entries on it new times."""
    trip = _get_trip(db, trip_id)
    if trip.shape != TripShape.MULTI_DAY:
        raise _unprocessable(NO_DAYS)
    days = list(trip.days)
    try:
        check_day_count(len(days) + 1)
    except DayRefused as refused:
        raise _unprocessable(str(refused)) from None
    index = _index_after(days, payload.after_id, AFTER_NOT_ON_TRIP)
    day = TripDay(title=payload.title, notes=payload.notes)
    days.insert(len(days) if index is None else index, day)
    arrange_days(trip, days)
    trip.days.append(day)
    return _saved(db, trip)


@router.put("/api/trips/{trip_id}/days/order", response_model=TripResponse)
def order_days(trip_id: int, payload: WholeOrder, db: Session = Depends(get_db)):
    trip = _get_trip(db, trip_id)
    known = {day.id: day for day in trip.days}
    try:
        check_order(payload.ids, known, noun="day", where="on this trip")
    except OrderRefused as refused:
        raise _unprocessable(str(refused)) from None
    arrange_days(trip, [known[day_id] for day_id in payload.ids])
    return _saved(db, trip)


@router.patch("/api/trip-days/{day_id}", response_model=TripResponse)
def update_day(day_id: int, payload: TripDayUpdate, db: Session = Depends(get_db)):
    trip, day = _get_day(db, day_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(day, field, value)
    return _saved(db, trip)


@router.delete("/api/trip-days/{day_id}", status_code=204)
def delete_day(day_id: int, db: Session = Depends(get_db)):
    """Its entries go with it, by cascade, and every later day moves up one."""
    trip, day = _get_day(db, day_id)
    days = [other for other in trip.days if other is not day]
    try:
        check_day_count(len(days))
    except DayRefused as refused:
        raise _unprocessable(str(refused)) from None
    arrange_days(trip, days)
    db.delete(day)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/api/trip-days/{day_id}/order", response_model=TripResponse)
def order_entries(day_id: int, payload: WholeOrder, db: Session = Depends(get_db)):
    trip, day = _get_day(db, day_id)
    known = {leg.id: leg for leg in entries_of(trip, day)}
    try:
        check_order(payload.ids, known, noun="entry", where="on this day")
    except OrderRefused as refused:
        raise _unprocessable(str(refused)) from None
    if not in_time_order([known[leg_id] for leg_id in payload.ids]):
        raise _unprocessable(OUT_OF_TIME_ORDER)
    apply_order(known, payload.ids)
    return _saved(db, trip)


# --- legs -------------------------------------------------------------------


@router.post("/api/trips/{trip_id}/legs", response_model=TripLegResponse, status_code=201)
def create_leg(trip_id: int, payload: TripLegCreate, db: Session = Depends(get_db)):
    trip = _get_trip(db, trip_id)
    index = None
    attached = payload.attached_to_id is not None
    if attached:
        if payload.day_id is not None or payload.after_id is not None:
            raise _unprocessable(ATTACHED_WITH_A_DAY)
        entry = _entry_to_attach_to(db, trip_id, payload.entry_type, payload.attached_to_id)
        refusal = entry.day and time_refusal(entry.day, payload, attached=True)
        if refusal:
            raise _unprocessable(refusal)
    day = None if attached else _day_of(trip, payload.day_id)
    if attached:
        pass  # Judged above: it goes inside its entry, not in a day.
    elif day is None:
        if payload.entry_type != EntryType.TRANSPORT:
            raise _unprocessable(NO_DAYS)
        if payload.after_id is not None:
            raise _unprocessable(AFTER_NOT_ON_DAY)
    else:
        refusal = time_refusal(day, payload)
        if refusal:
            raise _unprocessable(refusal)
        index = _index_after(entries_of(trip, day), payload.after_id, AFTER_NOT_ON_DAY)
    _check_link(db, payload.packing_list_id)
    fields = payload.model_dump(exclude={"after_id"})
    fields["section"] = None if attached else section_in(trip.shape, payload.section)
    fields["links"] = link_rows(TripLegLink, fields["links"])
    leg = TripLeg(trip_id=trip_id, **fields)
    if day is not None:
        put_in_day(trip, day, leg, index)
    db.add(leg)
    remember_label(db, LabelKind.TICKET_TYPE, leg.ticket_type)
    settle_done(db, trip)
    _commit(db)
    db.refresh(leg)
    return leg


@router.post("/api/trip-legs/{leg_id}/backups", response_model=TripBackupResponse, status_code=201)
def create_backup(leg_id: int, payload: TripLegCreate, db: Session = Depends(get_db)):
    """A 備案 of an entry: the same fields, added under it. Nothing about the
    trip's readiness can change, so `done` is left alone."""
    leg = _get_leg(db, leg_id)
    if leg.backup_of_id is not None:
        raise HTTPException(status_code=422, detail=BACKUP_OF_A_BACKUP)
    if payload.packing_list_id is not None:
        raise HTTPException(status_code=422, detail=BACKUP_WITH_A_LIST)
    if payload.entry_type != leg.entry_type:
        raise _unprocessable(BACKUP_OF_ANOTHER_TYPE)
    if payload.day_id is not None or payload.after_id is not None:
        raise _unprocessable(BACKUP_WITH_A_DAY)
    if payload.attached_to_id is not None:
        raise _unprocessable(ATTACH_TARGET)
    if leg.on_day is not None:
        refusal = time_refusal(leg.on_day, payload, attached=leg.attached_to_id is not None)
        if refusal:
            raise _unprocessable(refusal)
    # A backup has no section of its own, whatever was sent, as a one-way
    # trip's entry has none.
    fields = payload.model_dump(exclude={"section", "day_id", "after_id"})
    fields["links"] = link_rows(TripLegLink, fields["links"])
    backup = TripLeg(trip_id=leg.trip_id, backup_of_id=leg.id, **fields)
    db.add(backup)
    remember_label(db, LabelKind.TICKET_TYPE, backup.ticket_type)
    db.commit()
    db.refresh(backup)
    return backup


@router.post("/api/trip-legs/{leg_id}/promote", response_model=TripLegResponse)
def promote_leg(leg_id: int, db: Session = Depends(get_db)):
    """設為主要: this backup becomes the main option, and the entry's option a
    backup. Answers with the entry. Unlike editing a backup this can make the
    trip not ready, since what was uncounted now counts, so `done` is settled."""
    backup = _get_leg(db, leg_id)
    if backup.backup_of_id is None:
        raise HTTPException(status_code=422, detail=ONLY_A_BACKUP)
    entry = _get_leg(db, backup.backup_of_id)
    promote_backup(backup, entry)
    if entry.day is not None:
        # Its time changed, so its place in the day may have to.
        put_in_day(entry.trip, entry.day, entry, entries_of(entry.trip, entry.day).index(entry))
    settle_done(db, entry.trip)
    db.commit()
    db.expire_all()
    return _get_leg(db, entry.id)


def _leg_refusals(leg: TripLeg, changes: dict) -> list[str]:
    """Why the leg as this PATCH would leave it cannot be stored.

    Fills `changes` as it goes: the arrival from the departure, and, when the
    type changes, every switch the body does not name from the new type's
    defaults.
    """
    refusals = field_refusals(leg.entry_type, changes)
    if changes.pop("entry_type", leg.entry_type) != leg.entry_type:
        refusals.append(ENTRY_TYPE_FIXED)
    if leg.backup_of_id is not None and changes.get("packing_list_id") is not None:
        refusals.append(BACKUP_WITH_A_LIST)
    departs = changes.get("departs_at", leg.departs_at)
    arrives = changes.get("arrives_at", leg.arrives_at)
    if changes.get("departs_at") is not None or changes.get("arrives_at") is not None:
        changes.setdefault("flexible_time", False)
    flexible = flexible_refusal(changes.get("flexible_time", leg.flexible_time), departs, arrives)
    if flexible:
        refusals.append(flexible)
    if leg.entry_type != EntryType.TRANSPORT:
        return refusals + [r for r in [arrival_refusal(departs, arrives)] if r]
    filled = fill_arrival(departs, arrives)
    if filled is not arrives:
        changes["arrives_at"] = filled
        changes["arrives_utc_offset"] = changes.get("departs_utc_offset", leg.departs_utc_offset)
    refusals += [r for r in [arrival_refusal(departs, filled)] if r]

    transport_type = changes.get("transport_type", leg.transport_type)
    if transport_type != leg.transport_type:
        for flag, value in default_flags(transport_type).items():
            changes.setdefault(flag, value)
    refusals += flag_refusals(transport_type, {f: changes[f] for f in FLAGS if f in changes})
    # Only a ride type sent is judged: one kept from an earlier type is not
    # shown, and switching back brings it back.
    if "ride_type" in changes:
        ride = ride_type_refusal(transport_type, changes["ride_type"])
        if ride:
            refusals.append(ride)
    return refusals


@dataclass(frozen=True)
class _Host:
    """Where a PATCH leaves an entry: the day its times are judged against, and,
    unless it is a backup or attached, the place in that day to ask for."""

    day: TripDay | None
    attached: bool = False
    placed: bool = False
    index: int | None = None


def _move(db: Session, leg: TripLeg, changes: dict) -> _Host:
    """Take `attached_to_id` and `day_id` out of `changes` and move the entry.

    The entry moves before the body's own times are judged and set, so a body
    naming both a day and a time means that time on that day. A meal keeps its
    times when it is attached: they are when it is eaten, whatever it belongs to.
    """
    day_id = changes.pop("day_id", None)
    attached_to_id = changes.pop("attached_to_id", leg.attached_to_id)
    if leg.backup_of_id is not None:
        if day_id is not None:
            raise _unprocessable(BACKUP_WITH_A_DAY)
        if attached_to_id is not None:
            raise _unprocessable(ATTACH_TARGET)
        entry = _get_leg(db, leg.backup_of_id)
        return _Host(entry.on_day, attached=entry.attached_to_id is not None)
    if attached_to_id is not None:
        if day_id is not None:
            raise _unprocessable(ATTACHED_WITH_A_DAY)
        entry = _entry_to_attach_to(db, leg.trip_id, leg.entry_type, attached_to_id)
        if leg.attached_to_id != attached_to_id:
            refusal = entry.day and time_refusal(entry.day, leg, attached=True)
            if refusal:
                raise _unprocessable(refusal)
            leg.attached_to = entry
            leg.day_id = leg.position = leg.section = None
        return _Host(entry.day, attached=True)
    if leg.attached_to_id is not None:
        if leg.trip.shape != TripShape.MULTI_DAY:
            raise _unprocessable(NOWHERE_TO_DETACH)
        detach(leg.trip, leg)
        _reload_entries(db, leg.trip, leg)
    if day_id is None or day_id == leg.day_id:
        if leg.day is None:
            return _Host(None)
        index = entries_of(leg.trip, leg.day).index(leg)
        return _Host(leg.day, placed=True, index=index)
    day = _day_of(leg.trip, day_id)
    shift_entries([leg], (day.date - leg.day.date).days)
    return _Host(day, placed=True)


def _reload_entries(db: Session, trip: Trip, meal: TripLeg) -> None:
    """After a `detach`: the meal is one of the trip's own entries now."""
    db.flush()
    db.refresh(meal, ["attached_to", "day"])
    db.refresh(trip, ["legs"])


@router.patch("/api/trip-legs/{leg_id}", response_model=TripLegResponse)
def update_leg(leg_id: int, payload: TripLegUpdate, db: Session = Depends(get_db)):
    leg = _get_leg(db, leg_id)
    changes = payload.model_dump(exclude_unset=True)
    try:
        host = _move(db, leg, changes)
    except HTTPException:
        db.rollback()
        raise
    refusals = _leg_refusals(leg, changes)
    # Judged as the PATCH would leave them, and only when it touches them.
    if host.day is not None and any(name in changes for name in TIME_FIELDS):
        times = SimpleNamespace(**{n: changes.get(n, getattr(leg, n)) for n in TIME_FIELDS})
        refusal = time_refusal(host.day, times, attached=host.attached)
        if refusal:
            refusals.append(refusal)
    if refusals:
        db.rollback()
        raise HTTPException(status_code=422, detail=" ".join(refusals))
    _check_link(db, changes.get("packing_list_id"), excluding=leg.id)
    if "section" in changes:
        changes["section"] = (
            None
            if leg.backup_of_id is not None or host.attached
            else section_in(leg.trip.shape, changes["section"])
        )
    if "links" in changes:
        leg.links = link_rows(TripLegLink, changes.pop("links"))
    for field, value in changes.items():
        setattr(leg, field, value)
    if host.placed:
        put_in_day(leg.trip, host.day, leg, host.index)
    remember_label(db, LabelKind.TICKET_TYPE, leg.ticket_type)
    settle_done(db, leg.trip)
    _commit(db)
    db.refresh(leg)
    return leg


@router.delete("/api/trip-legs/{leg_id}", status_code=204)
def delete_leg(leg_id: int, db: Session = Depends(get_db)):
    """Its backups go with it. Its meals get a day of their own on a multi-day
    trip; no other has anywhere for them, so there they go too."""
    leg = _get_leg(db, leg_id)
    if leg.day is not None:
        for meal in reversed(leg.meals[:]):
            detach(leg.trip, meal)
            _reload_entries(db, leg.trip, meal)
        db.refresh(leg, ["meals"])
    db.delete(leg)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
