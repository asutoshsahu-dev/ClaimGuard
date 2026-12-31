"""Add RBAC role, email verification, TOTP 2FA, reset/verification tokens, DLQ status, indexes, and Postgres RLS policies

Revision ID: 0005_auth_security_and_indexes
Revises: 0004_document_notes
Create Date: 2026-12-31 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0005_auth_security_and_indexes"
down_revision: str | None = "0004_document_notes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_RLS_TABLES = (
    "items",
    "subscriptions",
    "documents",
    "document_chunks",
    "notifications",
    "audit_logs",
    "idempotency_keys",
    "refresh_tokens",
    "password_reset_tokens",
    "email_verification_tokens",
    "ai_conversations",
    "ai_messages",
    "warranty_claims",
)


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    with op.batch_alter_table("users") as batch:
        batch.add_column(
            sa.Column("role", sa.String(length=20), nullable=False, server_default="user")
        )
        batch.add_column(
            sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch.add_column(sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("totp_secret_encrypted", sa.Text(), nullable=True))
        batch.add_column(
            sa.Column("totp_enabled", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch.add_column(sa.Column("recovery_codes_json", sa.JSON(), nullable=True))

    op.create_table(
        "password_reset_tokens",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_pw_reset_user_expires", "password_reset_tokens", ["user_id", "expires_at"])
    op.create_index("ix_password_reset_tokens_token_hash", "password_reset_tokens", ["token_hash"])

    op.create_table(
        "email_verification_tokens",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_email_verify_user_expires", "email_verification_tokens", ["user_id", "expires_at"]
    )
    op.create_index(
        "ix_email_verification_tokens_token_hash", "email_verification_tokens", ["token_hash"]
    )

    op.create_index(
        "ix_items_user_archived_purchase", "items", ["user_id", "archived_at", "purchase_date"]
    )
    op.create_index("ix_documents_user_status", "documents", ["user_id", "processing_status"])

    if dialect == "postgresql":
        op.drop_constraint("ck_outbox_status", "notification_outbox", type_="check")
        op.create_check_constraint(
            "ck_outbox_status",
            "notification_outbox",
            "status IN ('pending', 'processing', 'sent', 'failed', 'dead_letter')",
        )
        for table in _RLS_TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"DROP POLICY IF EXISTS {table}_owner_isolation ON {table}")
            op.execute(
                f"""
                CREATE POLICY {table}_owner_isolation ON {table}
                USING (
                    current_setting('app.current_user_id', true) IS NULL
                    OR current_setting('app.current_user_id', true) = ''
                    OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                )
                """
            )
    else:
        with op.batch_alter_table("notification_outbox") as batch:
            batch.drop_constraint("ck_outbox_status", type_="check")
            batch.create_check_constraint(
                "ck_outbox_status",
                "status IN ('pending', 'processing', 'sent', 'failed', 'dead_letter')",
            )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "postgresql":
        for table in _RLS_TABLES:
            op.execute(f"DROP POLICY IF EXISTS {table}_owner_isolation ON {table}")
            op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
        op.drop_constraint("ck_outbox_status", "notification_outbox", type_="check")
        op.create_check_constraint(
            "ck_outbox_status",
            "notification_outbox",
            "status IN ('pending', 'processing', 'sent', 'failed')",
        )
    else:
        with op.batch_alter_table("notification_outbox") as batch:
            batch.drop_constraint("ck_outbox_status", type_="check")
            batch.create_check_constraint(
                "ck_outbox_status",
                "status IN ('pending', 'processing', 'sent', 'failed')",
            )

    op.drop_index("ix_documents_user_status", table_name="documents")
    op.drop_index("ix_items_user_archived_purchase", table_name="items")

    op.drop_index("ix_email_verification_tokens_token_hash", table_name="email_verification_tokens")
    op.drop_index("ix_email_verify_user_expires", table_name="email_verification_tokens")
    op.drop_table("email_verification_tokens")

    op.drop_index("ix_password_reset_tokens_token_hash", table_name="password_reset_tokens")
    op.drop_index("ix_pw_reset_user_expires", table_name="password_reset_tokens")
    op.drop_table("password_reset_tokens")

    with op.batch_alter_table("users") as batch:
        batch.drop_column("recovery_codes_json")
        batch.drop_column("totp_enabled")
        batch.drop_column("totp_secret_encrypted")
        batch.drop_column("email_verified_at")
        batch.drop_column("email_verified")
        batch.drop_column("role")
