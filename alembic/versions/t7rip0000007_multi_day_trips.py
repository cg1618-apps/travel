"""a trip can be 多日: days, each an ordered mix of transport, spots and sleeps

`trip.shape` replaces `trip.round_trip` and is backfilled from it; `start_date`
is set exactly on a multi-day trip. `trip_day` is one day of one.

`trip_leg.entry_type` tells transport from a spot or a sleep, and every existing
entry is transport. `from_place`, `to_place` and `transport_type` become
nullable because a spot has a `place` instead; a CHECK says which entry has
which. `transport_type` loses its server default, which would give a spot one.

The downgrade deletes the spots and sleeps (their backups go with them) and
drops the days: a multi-day trip becomes one-way with its transport, still in
time order. Day titles, remarks and the order are lost with their columns.

Revision ID: t7rip0000007
Revises: t6rip0000006
Create Date: 2026-12-30

"""

import sqlalchemy as sa

from alembic import op

revision = "t7rip0000007"
down_revision = "t6rip0000006"
branch_labels = None
depends_on = None

#: Name to condition, in the order they are created.
LEG_CHECKS = {
    "ck_trip_leg_entry_type": "entry_type IN ('transport', 'spot', 'lodging')",
    "ck_trip_leg_places_fit_entry_type": (
        "(entry_type = 'transport' AND from_place IS NOT NULL AND to_place IS NOT NULL "
        "AND transport_type IS NOT NULL AND place IS NULL AND companions IS NULL) OR "
        "(entry_type <> 'transport' AND from_place IS NULL AND to_place IS NULL "
        "AND transport_type IS NULL AND place IS NOT NULL)"
    ),
    "ck_trip_leg_room_only_on_lodging": (
        "entry_type = 'lodging' OR (room_type IS NULL AND room_number IS NULL)"
    ),
    "ck_trip_leg_spot_has_no_booking": (
        "entry_type <> 'spot' OR (price IS NULL AND booking_code IS NULL)"
    ),
    "ck_trip_leg_position_iff_day": "(day_id IS NULL) = (position IS NULL)",
    "ck_trip_leg_day_has_no_section": "day_id IS NULL OR section IS NULL",
    "ck_trip_leg_backup_has_no_day": "backup_of_id IS NULL OR day_id IS NULL",
}


def upgrade() -> None:
    op.add_column(
        "trip", sa.Column("shape", sa.String(), server_default="one_way", nullable=False)
    )
    op.execute("UPDATE trip SET shape = 'round_trip' WHERE round_trip")
    op.drop_column("trip", "round_trip")
    op.add_column("trip", sa.Column("start_date", sa.Date(), nullable=True))
    op.create_check_constraint(
        "ck_trip_shape", "trip", "shape IN ('one_way', 'round_trip', 'multi_day')"
    )
    op.create_check_constraint(
        "ck_trip_start_date_iff_multi_day",
        "trip",
        "(shape = 'multi_day') = (start_date IS NOT NULL)",
    )

    op.create_table(
        "trip_day",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(["trip_id"], ["trip.id"], ondelete="CASCADE", name="fk_trip_day_trip"),
    )
    op.create_index("ix_trip_day_trip_id", "trip_day", ["trip_id"])

    op.add_column(
        "trip_leg",
        sa.Column("entry_type", sa.String(), server_default="transport", nullable=False),
    )
    op.add_column("trip_leg", sa.Column("day_id", sa.Integer(), nullable=True))
    op.add_column("trip_leg", sa.Column("position", sa.Integer(), nullable=True))
    for name in ("place", "companions", "room_type", "room_number"):
        op.add_column("trip_leg", sa.Column(name, sa.String(), nullable=True))
    op.create_foreign_key(
        "fk_trip_leg_day", "trip_leg", "trip_day", ["day_id"], ["id"], ondelete="CASCADE"
    )
    op.create_index("ix_trip_leg_day_id", "trip_leg", ["day_id"])
    op.alter_column("trip_leg", "from_place", nullable=True)
    op.alter_column("trip_leg", "to_place", nullable=True)
    op.alter_column("trip_leg", "transport_type", nullable=True, server_default=None)
    for name, condition in LEG_CHECKS.items():
        op.create_check_constraint(name, "trip_leg", condition)


def downgrade() -> None:
    op.execute("DELETE FROM trip_leg WHERE entry_type <> 'transport'")
    for name in reversed(LEG_CHECKS):
        op.drop_constraint(name, "trip_leg", type_="check")
    op.alter_column("trip_leg", "transport_type", nullable=False, server_default="other")
    op.alter_column("trip_leg", "to_place", nullable=False)
    op.alter_column("trip_leg", "from_place", nullable=False)
    op.drop_index("ix_trip_leg_day_id", table_name="trip_leg")
    op.drop_constraint("fk_trip_leg_day", "trip_leg", type_="foreignkey")
    for name in ("room_number", "room_type", "companions", "place", "position", "day_id",
                 "entry_type"):
        op.drop_column("trip_leg", name)

    op.drop_index("ix_trip_day_trip_id", table_name="trip_day")
    op.drop_table("trip_day")

    op.add_column(
        "trip", sa.Column("round_trip", sa.Boolean(), server_default="false", nullable=False)
    )
    op.execute("UPDATE trip SET round_trip = true WHERE shape = 'round_trip'")
    op.drop_constraint("ck_trip_start_date_iff_multi_day", "trip", type_="check")
    op.drop_constraint("ck_trip_shape", "trip", type_="check")
    op.drop_column("trip", "start_date")
    op.drop_column("trip", "shape")
