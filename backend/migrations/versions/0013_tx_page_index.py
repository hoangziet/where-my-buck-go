"""Index owner-scoped keyset pagination for active transactions.

Revision ID: 0013_tx_page_index
Revises: 0012_salary_pin
"""

import sqlalchemy as sa
from alembic import op

revision = "0013_tx_page_index"
down_revision = "0012_salary_pin"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_transactions_owner_page",
        "transactions",
        ["owner_id", sa.text("occurred_date DESC"), sa.text("occurred_time DESC"), sa.text("id DESC")],
        postgresql_where=sa.text("deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_transactions_owner_page", table_name="transactions")
