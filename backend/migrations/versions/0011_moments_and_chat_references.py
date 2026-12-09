"""Classify photo attachments as moments or receipts and store chat transaction references.

Revision ID: 0011_moments_and_chat_references
Revises: 0010_row_level_security
"""

import sqlalchemy as sa
from alembic import op

revision = "0011_moments_and_chat_references"
down_revision = "0010_row_level_security"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("evidence", sa.Column("image_kind", sa.String(16), nullable=True))
    op.add_column("chat_messages", sa.Column("referenced_transaction_ids", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("chat_messages", "referenced_transaction_ids")
    op.drop_column("evidence", "image_kind")
