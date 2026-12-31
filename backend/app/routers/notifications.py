from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.errors import AppError
from app.models import Notification, User, WarrantyCoverage
from app.schemas import (
    NotificationOut,
    NotificationPreferencesOut,
    UpdateNotificationPreferencesRequest,
)
from app.services.cache import cache

router = APIRouter(tags=["notifications"])


def _coverage_item_map(db: Session, notifications: list[Notification]) -> dict[UUID, UUID]:
    """Batch-loads item_id for warranty notifications in one query to avoid N+1 reads."""
    cov_ids = [n.target_id for n in notifications if n.target_type == "warranty"]
    if not cov_ids:
        return {}
    rows = db.execute(
        select(WarrantyCoverage.id, WarrantyCoverage.item_id).where(
            WarrantyCoverage.id.in_(cov_ids)
        )
    ).all()
    return {cov_id: item_id for cov_id, item_id in rows}


def _action_url(n: Notification, cov_item_map: dict[UUID, UUID]) -> str:
    if n.target_type == "return":
        return f"/purchases/{n.target_id}"
    if n.target_type == "subscription":
        return "/subscriptions"
    item_id = cov_item_map.get(n.target_id)
    if item_id is not None:
        return f"/purchases/{item_id}"
    return "/purchases"


@router.get("/notifications", response_model=list[NotificationOut])
def list_notifications(
    unread_only: bool = False,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[NotificationOut]:
    stmt = select(Notification).where(Notification.user_id == current_user.id)
    if unread_only:
        stmt = stmt.where(Notification.is_read.is_(False))
    rows = list(
        db.scalars(
            stmt.order_by(Notification.created_at.desc()).offset(offset).limit(limit)
        ).all()
    )
    cov_map = _coverage_item_map(db, rows)
    return [
        NotificationOut(
            id=r.id,
            target_type=r.target_type,
            target_id=r.target_id,
            window_key=r.window_key,
            title=r.title,
            message=r.message,
            is_read=r.is_read,
            created_at=r.created_at,
            action_url=_action_url(r, cov_map),
        )
        for r in rows
    ]


@router.patch("/notifications/{notification_id}/read", response_model=NotificationOut)
def mark_read(
    notification_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationOut:
    n = db.scalar(
        select(Notification).where(
            Notification.id == notification_id, Notification.user_id == current_user.id
        )
    )
    if n is None:
        raise AppError("NOT_FOUND", "Notification not found.", status.HTTP_404_NOT_FOUND)
    n.is_read = True
    db.commit()
    cache.delete_prefix(f"dash:{current_user.id}:")
    db.refresh(n)
    cov_map = _coverage_item_map(db, [n])
    return NotificationOut(
        id=n.id,
        target_type=n.target_type,
        target_id=n.target_id,
        window_key=n.window_key,
        title=n.title,
        message=n.message,
        is_read=n.is_read,
        created_at=n.created_at,
        action_url=_action_url(n, cov_map),
    )


@router.post("/notifications/read-all")
def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    res = db.execute(
        update(Notification)
        .where(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    db.commit()
    cache.delete_prefix(f"dash:{current_user.id}:")
    return {"updated": int(res.rowcount or 0)}


@router.get("/notification-preferences", response_model=NotificationPreferencesOut)
def get_preferences(
    current_user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> NotificationPreferencesOut:
    return NotificationPreferencesOut(
        email_notifications_enabled=current_user.email_notifications_enabled,
        timezone=current_user.timezone,
        email_provider_configured=settings.email_enabled,
    )


@router.patch("/notification-preferences", response_model=NotificationPreferencesOut)
def update_preferences(
    payload: UpdateNotificationPreferencesRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> NotificationPreferencesOut:
    if payload.email_notifications_enabled is not None:
        current_user.email_notifications_enabled = payload.email_notifications_enabled
    if payload.timezone is not None:
        current_user.timezone = payload.timezone
    db.commit()
    db.refresh(current_user)
    return NotificationPreferencesOut(
        email_notifications_enabled=current_user.email_notifications_enabled,
        timezone=current_user.timezone,
        email_provider_configured=settings.email_enabled,
    )
