"""Initial ClaimGuard schema

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-25 00:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from app.config import get_settings

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _json_type() -> sa.types.TypeEngine:
    return sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def _ts_type() -> sa.types.TypeEngine:
    return sa.DateTime(timezone=True)


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"
    settings = get_settings()

    if is_pg:
        op.execute("CREATE EXTENSION IF NOT EXISTS vector")
        from pgvector.sqlalchemy import Vector

        embedding_type: sa.types.TypeEngine = Vector(settings.embedding_dimensions)
    else:
        embedding_type = sa.JSON()

    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="Asia/Kolkata"),
        sa.Column("email_notifications_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.Column("updated_at", _ts_type(), nullable=False),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )
    op.create_index("ix_users_email", "users", ["email"])

    op.create_table(
        "items",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("brand", sa.String(100), nullable=True),
        sa.Column("merchant", sa.String(150), nullable=True),
        sa.Column("category", sa.String(60), nullable=True),
        sa.Column("purchase_date", sa.Date(), nullable=False),
        sa.Column("date_basis", sa.String(30), nullable=False, server_default="purchase_date"),
        sa.Column("return_deadline_date", sa.Date(), nullable=True),
        sa.Column("return_policy_type", sa.String(20), nullable=True),
        sa.Column("return_policy_source", sa.Text(), nullable=True),
        sa.Column("price_paise", sa.BigInteger(), nullable=True),
        sa.Column("currency", sa.String(3), nullable=False, server_default="INR"),
        sa.Column("serial_number", sa.String(150), nullable=True),
        sa.Column("invoice_number", sa.String(150), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("document_id", sa.Uuid(), nullable=True),
        sa.Column("archived_at", _ts_type(), nullable=True),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.Column("updated_at", _ts_type(), nullable=False),
        sa.CheckConstraint("price_paise IS NULL OR price_paise >= 0", name="ck_items_price_nonneg"),
        sa.CheckConstraint(
            "date_basis IN ('purchase_date', 'delivery_date', 'activation_date', 'manual')",
            name="ck_items_date_basis",
        ),
        sa.CheckConstraint(
            "return_policy_type IS NULL OR return_policy_type IN "
            "('return', 'replacement', 'exchange', 'unknown')",
            name="ck_items_return_policy_type",
        ),
    )
    op.create_index("ix_items_user_purchase_date", "items", ["user_id", "purchase_date"])
    op.create_index("ix_items_user_return_deadline", "items", ["user_id", "return_deadline_date"])

    op.create_table(
        "warranty_coverages",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("item_id", sa.Uuid(), sa.ForeignKey("items.id", ondelete="CASCADE"), nullable=False),
        sa.Column("part_name", sa.String(120), nullable=False),
        sa.Column("coverage_start_date", sa.Date(), nullable=False),
        sa.Column("duration_months", sa.Integer(), nullable=True),
        sa.Column("expires_on", sa.Date(), nullable=False),
        sa.Column("source_type", sa.String(24), nullable=False, server_default="user_entered"),
        sa.Column("source_excerpt", sa.Text(), nullable=True),
        sa.Column("coverage_notes", sa.Text(), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="active"),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.Column("updated_at", _ts_type(), nullable=False),
        sa.CheckConstraint(
            "duration_months IS NULL OR duration_months > 0",
            name="ck_coverages_duration_positive",
        ),
        sa.CheckConstraint(
            "source_type IN ('document', 'user_entered', 'manufacturer_confirmed')",
            name="ck_coverages_source_type",
        ),
        sa.CheckConstraint(
            "status IN ('active', 'expiring_soon', 'expired', 'claimed', 'void')",
            name="ck_coverages_status",
        ),
    )
    op.create_index("ix_coverages_item_expires", "warranty_coverages", ["item_id", "expires_on"])

    op.create_table(
        "subscriptions",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("service_name", sa.String(150), nullable=False),
        sa.Column("payment_method", sa.String(50), nullable=False),
        sa.Column("billing_cycle", sa.String(20), nullable=False, server_default="trial"),
        sa.Column("start_date", sa.Date(), nullable=True),
        sa.Column("trial_ends_at", _ts_type(), nullable=True),
        sa.Column("next_charge_at", _ts_type(), nullable=False),
        sa.Column("renewal_amount_paise", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False, server_default="INR"),
        sa.Column("cancel_url", sa.Text(), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="trial_active"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.Column("updated_at", _ts_type(), nullable=False),
        sa.CheckConstraint("renewal_amount_paise >= 0", name="ck_subscriptions_amount_nonneg"),
        sa.CheckConstraint(
            "billing_cycle IN ('trial', 'monthly', 'yearly', 'other')",
            name="ck_subscriptions_billing_cycle",
        ),
        sa.CheckConstraint(
            "status IN ('trial_active', 'paid_active', 'cancelled', 'inactive')",
            name="ck_subscriptions_status",
        ),
    )
    op.create_index(
        "ix_subscriptions_user_charge_status",
        "subscriptions",
        ["user_id", "next_charge_at", "status"],
    )

    op.create_table(
        "documents",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("item_id", sa.Uuid(), sa.ForeignKey("items.id", ondelete="SET NULL"), nullable=True),
        sa.Column("original_filename", sa.String(255), nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False),
        sa.Column("mime_type", sa.String(100), nullable=False),
        sa.Column("file_size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("processing_status", sa.String(30), nullable=False, server_default="uploaded"),
        sa.Column("extracted_text", sa.Text(), nullable=True),
        sa.Column("processing_error", sa.Text(), nullable=True),
        sa.Column("uploaded_at", _ts_type(), nullable=False),
        sa.Column("processed_at", _ts_type(), nullable=True),
        sa.CheckConstraint("file_size_bytes > 0", name="ck_documents_size_positive"),
        sa.CheckConstraint(
            "processing_status IN "
            "('uploaded', 'queued', 'processing', 'needs_review', 'completed', 'failed')",
            name="ck_documents_status",
        ),
        sa.UniqueConstraint("user_id", "sha256", name="uq_documents_user_sha256"),
    )
    op.create_index("ix_documents_user_uploaded", "documents", ["user_id", "uploaded_at"])

    op.create_table(
        "document_extractions",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "document_id",
            sa.Uuid(),
            sa.ForeignKey("documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("schema_version", sa.String(30), nullable=False, server_default="v1"),
        sa.Column("extraction_json", _json_type(), nullable=False),
        sa.Column("model_provider", sa.String(80), nullable=True),
        sa.Column("model_name", sa.String(120), nullable=True),
        sa.Column("created_at", _ts_type(), nullable=False),
    )
    op.create_index("ix_document_extractions_document_id", "document_extractions", ["document_id"])

    op.create_table(
        "document_chunks",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "document_id",
            sa.Uuid(),
            sa.ForeignKey("documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("page_number", sa.Integer(), nullable=True),
        sa.Column("chunk_index", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("embedding", embedding_type, nullable=True),
        sa.Column("metadata", _json_type(), nullable=False),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.UniqueConstraint("document_id", "chunk_index", name="uq_chunks_document_index"),
    )
    op.create_index("ix_chunks_user_document", "document_chunks", ["user_id", "document_id"])

    if is_pg:
        op.execute(
            "CREATE INDEX IF NOT EXISTS ix_chunks_content_fts "
            "ON document_chunks USING gin (to_tsvector('english', content))"
        )
        if settings.embedding_dimensions <= 2000:
            op.execute(
                "CREATE INDEX IF NOT EXISTS ix_chunks_embedding_hnsw "
                "ON document_chunks USING hnsw (embedding vector_cosine_ops)"
            )

    op.create_table(
        "notifications",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("target_type", sa.String(30), nullable=False),
        sa.Column("target_id", sa.Uuid(), nullable=False),
        sa.Column("window_key", sa.String(30), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.CheckConstraint(
            "target_type IN ('return', 'warranty', 'subscription')",
            name="ck_notifications_target_type",
        ),
        sa.UniqueConstraint(
            "user_id", "target_type", "target_id", "window_key", name="uq_notifications_idemp"
        ),
    )
    op.create_index(
        "ix_notifications_user_read_created",
        "notifications",
        ["user_id", "is_read", "created_at"],
    )

    op.create_table(
        "notification_outbox",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "notification_id",
            sa.Uuid(),
            sa.ForeignKey("notifications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("channel", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_attempt_at", _ts_type(), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("sent_at", _ts_type(), nullable=True),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.CheckConstraint("channel IN ('email', 'in_app')", name="ck_outbox_channel"),
        sa.CheckConstraint(
            "status IN ('pending', 'processing', 'sent', 'failed')",
            name="ck_outbox_status",
        ),
        sa.UniqueConstraint("notification_id", "channel", name="uq_outbox_notification_channel"),
    )
    op.create_index(
        "ix_outbox_status_next_attempt",
        "notification_outbox",
        ["status", "next_attempt_at"],
    )

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("entity_type", sa.String(40), nullable=False),
        sa.Column("entity_id", sa.Uuid(), nullable=False),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("changed_fields", _json_type(), nullable=True),
        sa.Column("created_at", _ts_type(), nullable=False),
    )
    op.create_index("ix_audit_logs_user_created", "audit_logs", ["user_id", "created_at"])

    op.create_table(
        "idempotency_keys",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("scope", sa.String(50), nullable=False),
        sa.Column("key", sa.String(128), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("resource_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", _ts_type(), nullable=False),
        sa.UniqueConstraint("user_id", "scope", "key", name="uq_idempotency_user_scope_key"),
    )


def downgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"
    op.drop_table("idempotency_keys")
    op.drop_index("ix_audit_logs_user_created", table_name="audit_logs")
    op.drop_table("audit_logs")
    op.drop_index("ix_outbox_status_next_attempt", table_name="notification_outbox")
    op.drop_table("notification_outbox")
    op.drop_index("ix_notifications_user_read_created", table_name="notifications")
    op.drop_table("notifications")
    if is_pg:
        op.execute("DROP INDEX IF EXISTS ix_chunks_embedding_hnsw")
        op.execute("DROP INDEX IF EXISTS ix_chunks_content_fts")
    op.drop_index("ix_chunks_user_document", table_name="document_chunks")
    op.drop_table("document_chunks")
    op.drop_index("ix_document_extractions_document_id", table_name="document_extractions")
    op.drop_table("document_extractions")
    op.drop_index("ix_documents_user_uploaded", table_name="documents")
    op.drop_table("documents")
    op.drop_index("ix_subscriptions_user_charge_status", table_name="subscriptions")
    op.drop_table("subscriptions")
    op.drop_index("ix_coverages_item_expires", table_name="warranty_coverages")
    op.drop_table("warranty_coverages")
    op.drop_index("ix_items_user_return_deadline", table_name="items")
    op.drop_index("ix_items_user_purchase_date", table_name="items")
    op.drop_table("items")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
