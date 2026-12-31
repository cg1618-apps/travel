"""Every model, re-exported so `from app import models` reaches all of them.

Alembic's autogenerate reads `Base.metadata`, which is only populated for
modules that have actually been imported - so a model missing from this file
is a table missing from the next migration, with nothing to say so.
"""

from app.models.label_option import LabelOption
from app.models.link import PackingListLink, TripLegLink, TripLink
from app.models.note import Note, NoteLink
from app.models.packing_item import PackingItem
from app.models.packing_list import PackingList
from app.models.transport import (
    TransportDeparture,
    TransportNote,
    TransportNoteLink,
    TransportOption,
    TransportRoute,
)
from app.models.trip import Trip, TripDay, TripLeg

__all__ = [
    "LabelOption",
    "Note",
    "NoteLink",
    "PackingItem",
    "PackingList",
    "PackingListLink",
    "TransportDeparture",
    "TransportNote",
    "TransportNoteLink",
    "TransportOption",
    "TransportRoute",
    "Trip",
    "TripDay",
    "TripLeg",
    "TripLegLink",
    "TripLink",
]
