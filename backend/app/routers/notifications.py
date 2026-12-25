from uuid import UUID

from fastapi import APIRouter, Depends, status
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

router = APIRouter(tags=["notifications"])


def _action_url(db: Session, n: Notification) -> str:
    if n.target_type == "return":
        return f"/purchases/{n.target_id}"
    if n.target_type == "subscription":
        return "/subscriptions"
    cov = db.get(WarrantyCoverage, n.target_id)
    if cov is not None:
        return f"/purchases/{cov.item_id}"
    return "/purchases"


@router.get("/notifications", response_model=list[NotificationOut])
def list_notifications(
    unread_only: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[NotificationOut]:
    stmt = select(Notification).where(Notification.user_id == current_user.id)
    if unread_only:
        stmt = stmt.where(Notification.is_read.is_(False))
    rows = db.scalars(stmt.order_by(Notification.created_at.desc()).limit(100)).all()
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
            action_url=_action_url(db, r),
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
    db.refresh(n)
    return NotificationOut(
        id=n.id,
        target_type=n.target_type,
        target_id=n.target_id,
        window_key=n.window_key,
        title=n.title,
        message=n.message,
        is_read=n.is_read,
        created_at=n.created_at,
        action_url=_action_url(db, n),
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
