from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user
from app.errors import AppError
from app.models import AuditLog, Subscription, User
from app.schemas import SubscriptionCreate, SubscriptionOut, SubscriptionUpdate
from app.services.cache import cache
from app.services.date_service import classify_urgency_datetime, hours_remaining

router = APIRouter(prefix="/subscriptions", tags=["subscriptions"])


def _serialize_sub(sub: Subscription, now: datetime) -> SubscriptionOut:
    hrs = hours_remaining(sub.next_charge_at, now)
    active = sub.status in {"trial_active", "paid_active"}
    high_risk = sub.status == "trial_active" and 0 <= hrs <= 72
    urgency = classify_urgency_datetime(sub.next_charge_at, now) if active else "SAFE"
    return SubscriptionOut(
        id=sub.id,
        service_name=sub.service_name,
        payment_method=sub.payment_method,
        billing_cycle=sub.billing_cycle,
        start_date=sub.start_date,
        trial_ends_at=sub.trial_ends_at,
        next_charge_at=sub.next_charge_at,
        renewal_amount_paise=sub.renewal_amount_paise,
        currency=sub.currency,
        cancel_url=sub.cancel_url,
        status=sub.status,
        notes=sub.notes,
        hours_until_charge=round(hrs, 1),
        high_risk_trial=high_risk,
        urgency=urgency,
        created_at=sub.created_at,
        updated_at=sub.updated_at,
    )


def _get_owned_sub(db: Session, user: User, sub_id: UUID) -> Subscription:
    sub = db.scalar(select(Subscription).where(Subscription.id == sub_id, Subscription.user_id == user.id))
    if sub is None:
        raise AppError("NOT_FOUND", "Subscription not found.", status.HTTP_404_NOT_FOUND)
    return sub


@router.get("", response_model=list[SubscriptionOut])
def list_subscriptions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SubscriptionOut]:
    now = datetime.now(UTC)
    rows = db.scalars(
        select(Subscription)
        .where(Subscription.user_id == current_user.id)
        .order_by(Subscription.next_charge_at.asc())
    ).all()
    return [_serialize_sub(r, now) for r in rows]


@router.post("", response_model=SubscriptionOut, status_code=status.HTTP_201_CREATED)
def create_subscription(
    payload: SubscriptionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubscriptionOut:
    sub = Subscription(
        user_id=current_user.id,
        service_name=payload.service_name.strip(),
        payment_method=payload.payment_method.strip(),
        billing_cycle=payload.billing_cycle,
        start_date=payload.start_date,
        trial_ends_at=payload.trial_ends_at,
        next_charge_at=payload.next_charge_at,
        renewal_amount_paise=payload.renewal_amount_paise,
        currency=payload.currency,
        cancel_url=payload.cancel_url,
        status=payload.status,
        notes=payload.notes,
    )
    db.add(sub)
    db.flush()
    db.add(
        AuditLog(
            user_id=current_user.id,
            entity_type="subscription",
            entity_id=sub.id,
            action="created",
            changed_fields={"service_name": sub.service_name, "status": sub.status},
        )
    )
    db.commit()
    cache.delete_prefix(f"dash:{current_user.id}:")
    db.refresh(sub)
    return _serialize_sub(sub, datetime.now(UTC))


@router.get("/{subscription_id}", response_model=SubscriptionOut)
def get_subscription(
    subscription_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubscriptionOut:
    sub = _get_owned_sub(db, current_user, subscription_id)
    return _serialize_sub(sub, datetime.now(UTC))


@router.patch("/{subscription_id}", response_model=SubscriptionOut)
def patch_subscription(
    subscription_id: UUID,
    payload: SubscriptionUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubscriptionOut:
    sub = _get_owned_sub(db, current_user, subscription_id)
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        if k in {"service_name", "payment_method"} and isinstance(v, str):
            v = v.strip()
        setattr(sub, k, v)
    db.add(
        AuditLog(
            user_id=current_user.id,
            entity_type="subscription",
            entity_id=sub.id,
            action="updated",
            changed_fields={k: str(v) for k, v in data.items()},
        )
    )
    db.commit()
    cache.delete_prefix(f"dash:{current_user.id}:")
    db.refresh(sub)
    return _serialize_sub(sub, datetime.now(UTC))


@router.post("/{subscription_id}/cancel", response_model=SubscriptionOut)
def cancel_subscription(
    subscription_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubscriptionOut:
    sub = _get_owned_sub(db, current_user, subscription_id)
    sub.status = "cancelled"
    db.add(
        AuditLog(
            user_id=current_user.id,
            entity_type="subscription",
            entity_id=sub.id,
            action="cancelled",
            changed_fields={"status": "cancelled"},
        )
    )
    db.commit()
    cache.delete_prefix(f"dash:{current_user.id}:")
    db.refresh(sub)
    return _serialize_sub(sub, datetime.now(UTC))


@router.delete("/{subscription_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_subscription(
    subscription_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    sub = _get_owned_sub(db, current_user, subscription_id)
    db.delete(sub)
    db.commit()
    cache.delete_prefix(f"dash:{current_user.id}:")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
