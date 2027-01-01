"""add paperwork_fee column to tenancies

Revision ID: 20270101_0017
Revises: 20261228_0016
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270101_0017"
down_revision: str | None = "20261228_0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("tenancies")}
    if "paperwork_fee" not in columns:
        op.add_column(
            "tenancies",
            sa.Column("paperwork_fee", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("tenancies")}
    if "paperwork_fee" in columns:
        op.drop_column("tenancies", "paperwork_fee")
