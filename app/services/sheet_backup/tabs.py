"""The restore tabs: one per table, declared once, in restore order.

The backup writes these and the restore reads them, so the tab name, the model
and the order live here and nowhere else - media's `SheetTab` registry, for
the reason media gives: it used to keep the three in separate lists, and they
had drifted.

**The order is the restore order, and it is strict**: a row is inserted after
every row it points at, so each foreign key finds its target.

    Packing List     -> Packing Item          (packing_item.list_id)
    Packing List     -> Packing List Link     (packing_list_link.list_id)
    Transport Route  -> Transport Option      (transport_option.route_id)
    Transport Option -> Transport Departure   (transport_departure.option_id)
    Transport Route  -> Transport Note        (transport_note.route_id)
    Transport Note   -> Transport Note Link   (transport_note_link.note_id)
    Trip             -> Trip Link             (trip_link.trip_id)
    Trip             -> Trip Day              (trip_day.trip_id)
    Trip             -> Trip Leg              (trip_leg.trip_id)
    Trip Day         -> Trip Leg              (trip_leg.day_id)
    Packing List     -> Trip Leg              (trip_leg.packing_list_id)
    Trip Leg         -> Trip Leg Link         (trip_leg_link.leg_id)
    Note             -> Note Link             (note_link.note_id)

Trip Leg also points at itself (`trip_leg.backup_of_id`). A tab order cannot
settle that one; the rows can, because a tab is written and restored by `id`
and a backup is always created after the entry it stands in for. So does
`trip_leg.attached_to_id`, where a meal can be older than its entry: that foreign
key is deferred, and judged once every row is in.

Label Option points at nothing and comes first; Note points at nothing either
and comes after the trips. Deleting runs the other way.
`tests/unit/test_sheet_backup_tabs.py` checks the order against the models'
own foreign keys and that every table is here.
"""

from dataclasses import dataclass

from sqlalchemy import Table

from app.models import (
    LabelOption,
    Note,
    NoteLink,
    PackingItem,
    PackingList,
    PackingListLink,
    TransportDeparture,
    TransportNote,
    TransportNoteLink,
    TransportOption,
    TransportRoute,
    Trip,
    TripDay,
    TripLeg,
    TripLegLink,
    TripLink,
)

#: The tab holding when the backup ran, the revision, and the row counts.
BACKUP_INFO = "Backup Info"


@dataclass(frozen=True)
class RestoreTab:
    name: str
    model: type

    @property
    def table(self) -> Table:
        return self.model.__table__


RESTORE_TABS: tuple[RestoreTab, ...] = (
    RestoreTab("Label Option", LabelOption),
    RestoreTab("Packing List", PackingList),
    RestoreTab("Packing Item", PackingItem),
    RestoreTab("Packing List Link", PackingListLink),
    RestoreTab("Transport Route", TransportRoute),
    RestoreTab("Transport Option", TransportOption),
    RestoreTab("Transport Departure", TransportDeparture),
    RestoreTab("Transport Note", TransportNote),
    RestoreTab("Transport Note Link", TransportNoteLink),
    RestoreTab("Trip", Trip),
    RestoreTab("Trip Link", TripLink),
    RestoreTab("Trip Day", TripDay),
    RestoreTab("Trip Leg", TripLeg),
    RestoreTab("Trip Leg Link", TripLegLink),
    RestoreTab("Note", Note),
    RestoreTab("Note Link", NoteLink),
)
