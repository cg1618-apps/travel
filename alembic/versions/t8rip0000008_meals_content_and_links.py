"""a trip entry can be a meal, a spot or meal has 內容, and lists, trips and
entries have links

`meal` is a fourth `entry_type` with exactly a spot's fields. `trip_leg.content`
is 內容, on a spot or a meal only.

`packing_list_link`, `trip_link` and `trip_leg_link` are the links under each
one's 備註.

The downgrade deletes the meals (their backups go with them), and 內容 and every
link with their column and tables.

Revision ID: t8rip0000008
Revises: t7rip0000007
Create Date: 2026-12-31

"""

import sqlalchemy as sa

from alembic import op

revision = "t8rip0000008"
down_revision = "t7rip0000007"
branch_labels = None
depends_on = None

#: Table to the column and table its rows hang off.
LINK_TABLES = {
    "packing_list_link": ("list_id", "packing_list"),
    "trip_link": ("trip_id", "trip"),
    "trip_leg_link": ("leg_id", "trip_leg"),
}


def _replace_check(name: str, condition: str) -> None:
    op.drop_constraint(name, "trip_leg", type_="check")
    op.create_check_constraint(name, "trip_leg", condition)


def upgrade() -> None:
    _replace_check(
        "ck_trip_leg_entry_type", "entry_type IN ('transport', 'spot', 'meal', 'lodging')"
    )
    _replace_check(
        "ck_trip_leg_spot_has_no_booking",
        "entry_type NOT IN ('spot', 'meal') OR (price IS NULL AND booking_code IS NULL)",
    )
    op.add_column("trip_leg", sa.Column("content", sa.Text(), nullable=True))
    op.create_check_constraint(
        "ck_trip_leg_content_only_on_spot_or_meal",
        "trip_leg",
        "entry_type IN ('spot', 'meal') OR content IS NULL",
    )
    for table, (column, owner) in LINK_TABLES.items():
        op.create_table(
            table,
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(column, sa.Integer(), nullable=False),
            sa.Column("url", sa.String(), nullable=False),
            sa.Column("title", sa.String(), nullable=True),
            sa.Column("position", sa.Integer(), server_default="0", nullable=False),
            sa.Column(
                "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
            ),
            sa.Column(
                "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
            ),
            sa.ForeignKeyConstraint(
                [column], [f"{owner}.id"], ondelete="CASCADE", name=f"fk_{table}_{owner}"
            ),
        )
        op.create_index(f"ix_{table}_{column}", table, [column])


def downgrade() -> None:
    for table, (column, _) in reversed(LINK_TABLES.items()):
        op.drop_index(f"ix_{table}_{column}", table_name=table)
        op.drop_table(table)
    op.execute("DELETE FROM trip_leg WHERE entry_type = 'meal'")
    op.drop_constraint("ck_trip_leg_content_only_on_spot_or_meal", "trip_leg", type_="check")
    op.drop_column("trip_leg", "content")
    _replace_check(
        "ck_trip_leg_spot_has_no_booking",
        "entry_type <> 'spot' OR (price IS NULL AND booking_code IS NULL)",
    )
    _replace_check("ck_trip_leg_entry_type", "entry_type IN ('transport', 'spot', 'lodging')")
