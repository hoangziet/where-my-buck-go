"""Enforce per-owner isolation with PostgreSQL row-level security.

Revision ID: 0010_row_level_security
Revises: 0009_salary_category
"""

from alembic import op

from where_my_buck_go.adapters.db import install_row_level_security, remove_row_level_security

revision = "0010_row_level_security"
down_revision = "0009_salary_category"
branch_labels = None
depends_on = None


def upgrade() -> None:
    install_row_level_security(op.get_bind())


def downgrade() -> None:
    remove_row_level_security(op.get_bind())
