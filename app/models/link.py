"""The links under a 備註: on a packing list, a trip, and a trip's entry.

A table each rather than one shared table, so every link has a real foreign key
and goes with its owner - the shape `note_link` already has.
"""

from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import TimestampMixin


class LinkMixin(TimestampMixin):
    """A URL with an optional title, in the order its owner lists them."""

    id: Mapped[int] = mapped_column(primary_key=True)
    url: Mapped[str] = mapped_column(String, nullable=False)
    title: Mapped[str | None] = mapped_column(String, nullable=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class PackingListLink(Base, LinkMixin):
    __tablename__ = "packing_list_link"

    list_id: Mapped[int] = mapped_column(
        ForeignKey("packing_list.id", ondelete="CASCADE", name="fk_packing_list_link_packing_list"),
        nullable=False,
        index=True,
    )


class TripLink(Base, LinkMixin):
    __tablename__ = "trip_link"

    trip_id: Mapped[int] = mapped_column(
        ForeignKey("trip.id", ondelete="CASCADE", name="fk_trip_link_trip"),
        nullable=False,
        index=True,
    )


class TripLegLink(Base, LinkMixin):
    __tablename__ = "trip_leg_link"

    leg_id: Mapped[int] = mapped_column(
        ForeignKey("trip_leg.id", ondelete="CASCADE", name="fk_trip_leg_link_trip_leg"),
        nullable=False,
        index=True,
    )


def link_rows[Link: LinkMixin](model: type[Link], links: list[dict]) -> list[Link]:
    """New rows for `links`, in order. Assigning them to an owner's `links`
    replaces what it had: delete-orphan removes the old rows."""
    return [model(**link, position=position) for position, link in enumerate(links)]
