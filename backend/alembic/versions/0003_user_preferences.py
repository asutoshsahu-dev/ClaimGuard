"""Add user default_currency and in_app_notifications_enabled

Revision ID: 0003_user_preferences
Revises: 0002_ai_copilot_insights
Create Date: 2026-12-25 19:15:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003_user_preferences"
down_revision: str | None = "0002_ai_copilot_insights"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(
            sa.Column("default_currency", sa.String(3), nullable=False, server_default="INR")
        )
        batch.add_column(
            sa.Column(
                "in_app_notifications_enabled",
                sa.Boolean(),
                nullable=False,
                server_default=sa.true(),
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.drop_column("in_app_notifications_enabled")
        batch.drop_column("default_currency")
