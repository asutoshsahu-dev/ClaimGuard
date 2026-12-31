import hmac
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import require_role
from app.errors import AppError
from app.models import AuditLog, NotificationOutbox, User, utcnow
from app.observability import metrics
from app.services.circuit_breaker import email_circuit, llm_circuit
from app.services.feature_flags import get_feature_flags
from app.services.security_tokens import verify_hmac_signature

router = APIRouter(tags=["platform"])


@router.get("/features")
def list_features(settings: Settings = Depends(get_settings)) -> dict[str, bool]:
    return get_feature_flags(settings)


@router.get("/admin/audit-summary")
def admin_audit_summary(
    _admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    total_users = int(db.scalar(select(func.count(User.id))) or 0)
    total_audits = int(db.scalar(select(func.count(AuditLog.id))) or 0)
    dlq_count = int(
        db.scalar(
            select(func.count(NotificationOutbox.id)).where(
                NotificationOutbox.status == "dead_letter"
            )
        )
        or 0
    )
    return {
        "total_users": total_users,
        "total_audit_events": total_audits,
        "dead_letter_outbox_count": dlq_count,
        "circuit_breakers": {
            "llm": llm_circuit.state,
            "email": email_circuit.state,
        },
        "latency": metrics.snapshot(),
    }


@router.get("/admin/outbox/dead-letters")
def list_dead_letters(
    limit: int = Query(default=50, ge=1, le=200),
    _admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    rows = db.scalars(
        select(NotificationOutbox)
        .where(NotificationOutbox.status == "dead_letter")
        .order_by(NotificationOutbox.created_at.desc())
        .limit(limit)
    ).all()
    return [
        {
            "id": str(r.id),
            "notification_id": str(r.notification_id),
            "channel": r.channel,
            "attempt_count": r.attempt_count,
            "last_error": r.last_error,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/admin/outbox/{outbox_id}/retry")
def retry_dead_letter(
    outbox_id: UUID,
    _admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    row = db.get(NotificationOutbox, outbox_id)
    if row is None or row.status != "dead_letter":
        raise AppError("NOT_FOUND", "Dead-letter outbox event not found.", status.HTTP_404_NOT_FOUND)
    row.status = "pending"
    row.attempt_count = 0
    row.next_attempt_at = utcnow()
    row.last_error = None
    db.commit()
    return {"id": str(row.id), "status": row.status}


@router.post("/webhooks/email")
async def email_webhook(
    request: Request,
    x_webhook_signature: str | None = Header(default=None, alias="X-Webhook-Signature"),
    settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    raw_body = await request.body()
    if not settings.webhook_secret:
        raise AppError(
            "WEBHOOK_NOT_CONFIGURED",
            "Webhook verification secret is not configured.",
            status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if not verify_hmac_signature(raw_body, x_webhook_signature, settings.webhook_secret):
        raise AppError("INVALID_SIGNATURE", "Invalid webhook signature.", status.HTTP_401_UNAUTHORIZED)
    return {"status": "accepted"}


def verify_metrics_token(
    x_cron_secret: str | None,
    settings: Settings,
) -> bool:
    return bool(x_cron_secret and hmac.compare_digest(x_cron_secret, settings.cron_secret))
