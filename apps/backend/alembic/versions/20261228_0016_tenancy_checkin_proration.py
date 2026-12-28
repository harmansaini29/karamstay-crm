"""add token_amount, prorate_first_month, and first_month_rent to tenancies

Revision ID: 20261228_0016
Revises: 20261010_0015
Create Date: 2026-12-28
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261228_0016"
down_revision: str | None = "20261010_0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tenancies",
        sa.Column("token_amount", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
    )
    op.add_column(
        "tenancies",
        sa.Column("prorate_first_month", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "tenancies",
        sa.Column("first_month_rent", sa.Numeric(12, 2), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("tenancies", "first_month_rent")
    op.drop_column("tenancies", "prorate_first_month")
    op.drop_column("tenancies", "token_amount")
