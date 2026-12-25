from collections import defaultdict
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.dependencies import get_current_user
from app.models import Item, Subscription, User
from app.services.ai.subscription_analyzer import _monthly_equivalent_paise
from app.services.date_service import days_remaining, hours_remaining, local_today

router = APIRouter(prefix="/insights", tags=["insights"])


@router.get("/overview")
def insights_overview(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    now = datetime.now(UTC)
    today = local_today(current_user.timezone, now)
    items = db.scalars(
        select(Item)
        .options(selectinload(Item.coverages))
        .where(Item.user_id == current_user.id, Item.archived_at.is_(None))
    ).all()
    subs = db.scalars(select(Subscription).where(Subscription.user_id == current_user.id)).all()

    total_purchase_paise = sum(i.price_paise or 0 for i in items)
    monthly_purchase_paise = sum(
        i.price_paise or 0 for i in items if i.purchase_date >= today - timedelta(days=30)
    )
    annual_purchase_paise = sum(
        i.price_paise or 0 for i in items if i.purchase_date >= today - timedelta(days=365)
    )

    active_warranties = 0
    expiring_warranties = 0
    expired_warranties = 0
    returns_approaching = 0
    for item in items:
        if item.return_deadline_date:
            rd = days_remaining(item.return_deadline_date, today)
            if 0 <= rd <= 15 and item.return_status not in {"returned", "refunded"}:
                returns_approaching += 1
        for c in item.coverages:
            if c.status in {"void", "claimed"}:
                continue
            cd = days_remaining(c.expires_on, today)
            if cd < 0:
                expired_warranties += 1
            elif cd <= 30:
                expiring_warranties += 1
                active_warranties += 1
            else:
                active_warranties += 1

    active_subs = [s for s in subs if s.status in {"trial_active", "paid_active"}]
    monthly_sub_paise = sum(
        _monthly_equivalent_paise(s) for s in active_subs if s.status == "paid_active"
    )
    upcoming_30d_sub_paise = sum(
        s.renewal_amount_paise
        for s in active_subs
        if 0 <= hours_remaining(s.next_charge_at, now) <= 30 * 24
    )

    return {
        "total_purchases": len(items),
        "total_purchase_paise": total_purchase_paise,
        "monthly_purchase_paise": monthly_purchase_paise,
        "annual_purchase_paise": annual_purchase_paise,
        "active_warranties": active_warranties,
        "expiring_warranties_30d": expiring_warranties,
        "expired_warranties": expired_warranties,
        "returns_approaching": returns_approaching,
        "active_subscriptions": len(active_subs),
        "monthly_subscription_paise": monthly_sub_paise,
        "annual_subscription_paise": monthly_sub_paise * 12,
        "upcoming_subscription_30d_paise": upcoming_30d_sub_paise,
    }


@router.get("/spending")
def insights_spending(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    items = db.scalars(
        select(Item).where(Item.user_id == current_user.id, Item.archived_at.is_(None))
    ).all()
    subs = db.scalars(
        select(Subscription).where(
            Subscription.user_id == current_user.id,
            Subscription.status.in_(("trial_active", "paid_active")),
        )
    ).all()

    by_month: dict[str, int] = defaultdict(int)
    by_category: dict[str, int] = defaultdict(int)
    for item in items:
        key = item.purchase_date.strftime("%Y-%m")
        by_month[key] += item.price_paise or 0
        by_category[item.category or "Uncategorized"] += item.price_paise or 0

    monthly_series = [
        {"month": m, "amount_paise": amt, "amount_rupees": round(amt / 100, 2)}
        for m, amt in sorted(by_month.items())[-12:]
    ]
    category_series = [
        {"category": cat, "amount_paise": amt, "amount_rupees": round(amt / 100, 2)}
        for cat, amt in sorted(by_category.items(), key=lambda x: x[1], reverse=True)
    ]
    subscription_breakdown = [
        {
            "id": str(s.id),
            "service_name": s.service_name,
            "billing_cycle": s.billing_cycle,
            "status": s.status,
            "renewal_amount_paise": s.renewal_amount_paise,
            "monthly_equivalent_paise": _monthly_equivalent_paise(s),
        }
        for s in sorted(subs, key=lambda x: x.renewal_amount_paise, reverse=True)
    ]
    return {
        "monthly_spending": monthly_series,
        "by_category": category_series,
        "subscriptions": subscription_breakdown,
    }


@router.get("/warranties")
def insights_warranties(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    today = local_today(current_user.timezone)
    items = db.scalars(
        select(Item)
        .options(selectinload(Item.coverages))
        .where(Item.user_id == current_user.id, Item.archived_at.is_(None))
    ).all()

    by_type: dict[str, int] = defaultdict(int)
    status_counts = {"active": 0, "expiring_soon": 0, "expired": 0, "claimed": 0, "void": 0}
    for item in items:
        for c in item.coverages:
            by_type[c.coverage_type] += 1
            if c.status in {"claimed", "void"}:
                status_counts[c.status] += 1
            else:
                diff = days_remaining(c.expires_on, today)
                if diff < 0:
                    status_counts["expired"] += 1
                elif diff <= 30:
                    status_counts["expiring_soon"] += 1
                else:
                    status_counts["active"] += 1
    return {
        "status_counts": status_counts,
        "by_type": [{"coverage_type": k, "count": v} for k, v in sorted(by_type.items())],
    }
