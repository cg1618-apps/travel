"""a meal has a 類型 and a 地點 and can be attached to another entry, a time can
be 彈性時間, and each time has a UTC offset

`trip_leg.attached_to_id` puts a meal inside a transport, a spot or a sleep. An
attached meal has no day, section or backup parent of its own. The foreign key is
deferred because a meal can be attached to an entry created after it, and the
sheet restore inserts by id.

`departs_utc_offset` and `arrives_utc_offset` are minutes; null is Taiwan's +480.

The downgrade puts each attached meal at the end of its entry's day, deletes the
ones whose entry has no day, since the old schema has nowhere for them, and drops
every value of the new columns.

Revision ID: t9rip0000009
Revises: t8rip0000008
Create Date: 2026-12-31

"""

import sqlalchemy as sa

from alembic import op

revision = "t9rip0000009"
down_revision = "t8rip0000008"
branch_labels = None
depends_on = None

CHECKS = {
    "ck_trip_leg_meal_type": (
        "meal_type IS NULL OR meal_type IN "
        "('breakfast', 'lunch', 'afternoon_tea', 'dinner', 'late_night', 'snack', 'other')"
    ),
    "ck_trip_leg_meal_fields_only_on_meal": (
        "entry_type = 'meal' OR (meal_type IS NULL AND location IS NULL)"
    ),
    "ck_trip_leg_attached_is_a_placeless_meal": (
        "attached_to_id IS NULL OR (entry_type = 'meal' AND backup_of_id IS NULL "
        "AND day_id IS NULL AND section IS NULL)"
    ),
    "ck_trip_leg_flexible_has_no_time": (
        "NOT flexible_time OR (departs_at IS NULL AND arrives_at IS NULL)"
    ),
    "ck_trip_leg_utc_offsets": (
        "(departs_utc_offset IS NULL OR departs_utc_offset BETWEEN -720 AND 840) AND "
        "(arrives_utc_offset IS NULL OR arrives_utc_offset BETWEEN -720 AND 840)"
    ),
}


def upgrade() -> None:
    op.add_column("trip_leg", sa.Column("location", sa.String(), nullable=True))
    op.add_column("trip_leg", sa.Column("meal_type", sa.String(), nullable=True))
    op.add_column("trip_leg", sa.Column("attached_to_id", sa.Integer(), nullable=True))
    op.add_column(
        "trip_leg",
        sa.Column("flexible_time", sa.Boolean(), server_default="false", nullable=False),
    )
    op.add_column("trip_leg", sa.Column("departs_utc_offset", sa.Integer(), nullable=True))
    op.add_column("trip_leg", sa.Column("arrives_utc_offset", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_trip_leg_attached_to",
        "trip_leg",
        "trip_leg",
        ["attached_to_id"],
        ["id"],
        ondelete="CASCADE",
        deferrable=True,
        initially="DEFERRED",
    )
    op.create_index("ix_trip_leg_attached_to_id", "trip_leg", ["attached_to_id"])
    for name, condition in CHECKS.items():
        op.create_check_constraint(name, "trip_leg", condition)


def downgrade() -> None:
    for name in reversed(CHECKS):
        op.drop_constraint(name, "trip_leg", type_="check")
    op.execute(
        "UPDATE trip_leg meal SET day_id = placed.day_id, position = placed.position FROM ("
        "  SELECT m.id, host.day_id,"
        "    (SELECT max(e.position) FROM trip_leg e WHERE e.day_id = host.day_id)"
        "    + row_number() OVER (PARTITION BY host.day_id ORDER BY m.departs_at NULLS LAST, m.id)"
        "    AS position"
        "  FROM trip_leg m JOIN trip_leg host ON host.id = m.attached_to_id"
        "  WHERE host.day_id IS NOT NULL"
        ") placed WHERE placed.id = meal.id"
    )
    op.execute("DELETE FROM trip_leg WHERE attached_to_id IS NOT NULL AND day_id IS NULL")
    # A deferred constraint's pending checks would refuse the ALTER below.
    op.execute("SET CONSTRAINTS ALL IMMEDIATE")
    op.drop_index("ix_trip_leg_attached_to_id", table_name="trip_leg")
    op.drop_constraint("fk_trip_leg_attached_to", "trip_leg", type_="foreignkey")
    for column in (
        "arrives_utc_offset", "departs_utc_offset", "flexible_time", "attached_to_id",
        "meal_type", "location",
    ):
        op.drop_column("trip_leg", column)
