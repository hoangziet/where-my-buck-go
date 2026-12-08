"""Replace the salary mode toggle with a user-chosen PIN and a short unlock window.

Revision ID: 0012_salary_pin
Revises: 0011_moments_and_chat_references
"""

import sqlalchemy as sa
from alembic import op

revision = "0012_salary_pin"
down_revision = "0011_moments_and_chat_references"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("salary_pin_hash", sa.String(512), nullable=True))
    op.add_column("users", sa.Column("salary_unlocked_until", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column(
        "salary_pin_failures", sa.Integer(), nullable=False, server_default="0",
    ))
    op.add_column("users", sa.Column("salary_pin_blocked_until", sa.DateTime(timezone=True), nullable=True))
    op.drop_column("users", "salary_mode_enabled")


def downgrade() -> None:
    op.add_column("users", sa.Column("salary_mode_enabled", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.drop_column("users", "salary_pin_blocked_until")
    op.drop_column("users", "salary_pin_failures")
    op.drop_column("users", "salary_unlocked_until")
    op.drop_column("users", "salary_pin_hash")
