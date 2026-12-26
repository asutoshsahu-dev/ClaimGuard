"""Add copilot, warranty claims, classification, return status, and refresh tokens

Revision ID: 0002_ai_copilot_insights
Revises: 0001_initial_schema
Create Date: 2026-12-25 14:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0002_ai_copilot_insights"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _json_type() -> sa.types.TypeEngine:
    return sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def _ts_type() -> sa.types.TypeEngine:
    return sa.DateTime(timezone=True)


def upgrade() -> None:
    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"

    with op.batch_alter_table("users") as batch:
        batch.add_column(
            sa.Column(
                "reminder_days_json",
                _json_type(),
                nullable=False,
                server_default=sa.text("'[30, 7, 3, 1, 0]'"),
            )
        )

    with op.batch_alter_table("items") as batch:
        batch.add_column(
            sa.Column("return_status", sa.String(24), nullable=False, server_default="not_started")
        )
        batch.add_column(sa.Column("return_instructions", sa.Text(), nullable=True))
        batch.add_column(sa.Column("order_id", sa.String(150), nullable=True))

    with op.batch_alter_table("warranty_coverages") as batch:
        batch.add_column(sa.Column("provider", sa.String(150), nullable=True))
        batch.add_column(
            sa.Column("coverage_type", sa.String(24), nullable=False, server_default="component")
        )
        batch.add_column(sa.Column("exclusions", sa.Text(), nullable=True))
        batch.add_column(sa.Column("claim_contact", sa.String(255), nullable=True))

    with op.batch_alter_table("subscriptions") as batch:
        batch.add_column(sa.Column("provider", sa.String(150), nullable=True))
        batch.add_column(sa.Column("cancellation_deadline", _ts_type(), nullable=True))
        if not is_sqlite:
            batch.drop_constraint("ck_subscriptions_billing_cycle", type_="check")
            batch.create_check_constraint(
                "ck_subscriptions_billing_cycle",
                "billing_cycle IN ('trial', 'monthly', 'quarterly', 'yearly', 'custom', 'other')",
            )

    with op.batch_alter_table("documents") as batch:
        batch.add_column(
            sa.Column("document_type", sa.String(32), nullable=False, server_default="invoice")
        )
        batch.add_column(sa.Column("classification_confidence", sa.Float(), nullable=True))
        batch.add_column(
            sa.Column("classification_source", sa.String(20), nullable=False, server_default="heuristic")
        )

    op.create_table(
        "refresh_tokens",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("expires_at", _ts_type(), nullable=False),
        sa.Column("revoked_at", _ts_type(), nullable=True),
        sa.Column("created_at", _ts_type(), nullable=False),
    )
    op.create_index("ix_refresh_tokens_token_hash", "refresh_tokens", ["token_hash"], unique=True)
    op.create_index("ix_refresh_tokens_user_expires", "refresh_tokens", ["user_id", "expires_at"])

    op.create_table(
        "ai_conversations",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.Column("updated_at", _ts_type(), nullable=False),
    )
    op.create_index(
        "ix_ai_conversations_user_updated", "ai_conversations", ["user_id", "updated_at"]
    )

    op.create_table(
        "ai_messages",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "conversation_id",
            sa.Uuid(),
            sa.ForeignKey("ai_conversations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("citations", _json_type(), nullable=False),
        sa.Column("insufficient_evidence", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("llm_used", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", _ts_type(), nullable=False),
    )
    op.create_index("ix_ai_messages_conv_created", "ai_messages", ["conversation_id", "created_at"])

    op.create_table(
        "warranty_claims",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("item_id", sa.Uuid(), sa.ForeignKey("items.id", ondelete="CASCADE"), nullable=False),
        sa.Column("coverage_id", sa.Uuid(), nullable=True),
        sa.Column("subject", sa.String(255), nullable=False),
        sa.Column("issue_description", sa.Text(), nullable=False),
        sa.Column("requested_resolution", sa.String(150), nullable=False),
        sa.Column("email_draft", sa.Text(), nullable=False),
        sa.Column("checklist", _json_type(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="draft"),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.Column("updated_at", _ts_type(), nullable=False),
    )
    op.create_index("ix_warranty_claims_user_created", "warranty_claims", ["user_id", "created_at"])


def downgrade() -> None:
    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"

    op.drop_index("ix_warranty_claims_user_created", table_name="warranty_claims")
    op.drop_table("warranty_claims")
    op.drop_index("ix_ai_messages_conv_created", table_name="ai_messages")
    op.drop_table("ai_messages")
    op.drop_index("ix_ai_conversations_user_updated", table_name="ai_conversations")
    op.drop_table("ai_conversations")
    op.drop_index("ix_refresh_tokens_user_expires", table_name="refresh_tokens")
    op.drop_index("ix_refresh_tokens_token_hash", table_name="refresh_tokens")
    op.drop_table("refresh_tokens")

    with op.batch_alter_table("documents") as batch:
        batch.drop_column("classification_source")
        batch.drop_column("classification_confidence")
        batch.drop_column("document_type")

    with op.batch_alter_table("subscriptions") as batch:
        if not is_sqlite:
            batch.drop_constraint("ck_subscriptions_billing_cycle", type_="check")
            batch.create_check_constraint(
                "ck_subscriptions_billing_cycle",
                "billing_cycle IN ('trial', 'monthly', 'yearly', 'other')",
            )
        batch.drop_column("cancellation_deadline")
        batch.drop_column("provider")

    with op.batch_alter_table("warranty_coverages") as batch:
        batch.drop_column("claim_contact")
        batch.drop_column("exclusions")
        batch.drop_column("coverage_type")
        batch.drop_column("provider")

    with op.batch_alter_table("items") as batch:
        batch.drop_column("order_id")
        batch.drop_column("return_instructions")
        batch.drop_column("return_status")

    with op.batch_alter_table("users") as batch:
        batch.drop_column("reminder_days_json")
