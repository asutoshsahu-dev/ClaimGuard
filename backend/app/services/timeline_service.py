from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.config import Settings
from app.models import Document, Item, Notification, Subscription, User
from app.schemas import (
    DashboardBootstrapOut,
    DashboardSummary,
    OnboardingChecklist,
    SubscriptionOut,
    TimelineEvent,
)
from app.services.date_service import (
    classify_urgency_date,
    classify_urgency_datetime,
    days_remaining,
    deadline_sort_key,
    hours_remaining,
    local_today,
)
from app.services.invoice_pipeline import is_ocr_available
from app.services.purchase_service import serialize_item


def build_timeline_events(
    db: Session,
    user: User,
    *,
    now: datetime | None = None,
    include_expired: bool = True,
    event_type: str | None = None,
) -> list[TimelineEvent]:
    ref_now = now or datetime.now(UTC)
    today = local_today(user.timezone, ref_now)
    events: list[TimelineEvent] = []

    items = (
        db.scalars(
            select(Item)
            .options(joinedload(Item.coverages))
            .where(Item.user_id == user.id, Item.archived_at.is_(None))
        )
        .unique()
        .all()
    )

    for item in items:
        if item.return_deadline_date and event_type in (None, "return"):
            diff = days_remaining(item.return_deadline_date, today)
            urgency = classify_urgency_date(item.return_deadline_date, today)
            if include_expired or urgency != "EXPIRED":
                policy_label = (item.return_policy_type or "return").capitalize()
                events.append(
                    TimelineEvent(
                        event_type="return",
                        target_id=item.id,
                        item_id=item.id,
                        title=f"{item.name} — {policy_label} window",
                        subtitle=item.merchant or item.brand or "Retailer policy",
                        deadline_date=item.return_deadline_date,
                        days_remaining=diff,
                        urgency=urgency,
                        status="expired" if diff < 0 else "active",
                        source_label="User entered" if not item.return_policy_source else "Policy note",
                        amount_paise=item.price_paise,
                        action_url=f"/purchases/{item.id}",
                    )
                )

        if event_type in (None, "warranty"):
            for cov in item.coverages:
                if cov.status in {"void", "claimed"}:
                    continue
                diff = days_remaining(cov.expires_on, today)
                urgency = classify_urgency_date(cov.expires_on, today)
                if include_expired or urgency != "EXPIRED":
                    source_map = {
                        "document": "Document",
                        "user_entered": "User entered",
                        "manufacturer_confirmed": "Manufacturer",
                    }
                    events.append(
                        TimelineEvent(
                            event_type="warranty",
                            target_id=cov.id,
                            item_id=item.id,
                            title=f"{item.name} — {cov.part_name}",
                            subtitle=item.brand or item.merchant or "Component warranty",
                            deadline_date=cov.expires_on,
                            days_remaining=diff,
                            urgency=urgency,
                            status="expired" if diff < 0 else cov.status,
                            source_label=source_map.get(cov.source_type, cov.source_type),
                            amount_paise=None,
                            action_url=f"/purchases/{item.id}",
                        )
                    )

    if event_type in (None, "subscription"):
        subs = db.scalars(
            select(Subscription).where(
                Subscription.user_id == user.id,
                Subscription.status.in_(("trial_active", "paid_active")),
            )
        ).all()
        for sub in subs:
            hrs = hours_remaining(sub.next_charge_at, ref_now)
            urgency = classify_urgency_datetime(sub.next_charge_at, ref_now)
            if include_expired or urgency != "EXPIRED":
                label = "Trial renewal" if sub.status == "trial_active" else "Subscription charge"
                events.append(
                    TimelineEvent(
                        event_type="subscription",
                        target_id=sub.id,
                        item_id=None,
                        title=f"{sub.service_name} — {label}",
                        subtitle=sub.payment_method,
                        deadline_at=sub.next_charge_at,
                        days_remaining=int(hrs // 24) if hrs >= 0 else -1,
                        hours_remaining=round(hrs, 1),
                        urgency=urgency,
                        status=sub.status,
                        source_label="Estimated renewal",
                        amount_paise=sub.renewal_amount_paise,
                        action_url="/subscriptions",
                    )
                )

    events.sort(key=lambda e: deadline_sort_key(e.deadline_date, e.deadline_at, user.timezone))
    return events


def build_dashboard_summary(
    db: Session,
    user: User,
    settings: Settings,
    *,
    now: datetime | None = None,
) -> DashboardSummary:
    ref_now = now or datetime.now(UTC)
    today = local_today(user.timezone, ref_now)

    # Batch document + unread notification counts into 1 DB round-trip (crucial for cross-region Postgres).
    total_documents, unread = db.execute(
        select(
            select(func.count(Document.id)).where(Document.user_id == user.id).scalar_subquery(),
            select(func.count(Notification.id))
            .where(Notification.user_id == user.id, Notification.is_read.is_(False))
            .scalar_subquery(),
        )
    ).one()
    total_documents = int(total_documents or 0)
    unread = int(unread or 0)

    # Single JOIN round-trip loads items and coverages together.
    items = (
        db.scalars(
            select(Item)
            .options(joinedload(Item.coverages))
            .where(Item.user_id == user.id, Item.archived_at.is_(None))
        )
        .unique()
        .all()
    )
    total_purchases = len(items)
    total_coverages = 0
    returns_closing_soon = 0
    warranties_active = 0
    for item in items:
        if item.return_deadline_date:
            diff = days_remaining(item.return_deadline_date, today)
            if 0 <= diff < 15:
                returns_closing_soon += 1
        total_coverages += len(item.coverages)
        for cov in item.coverages:
            if cov.status not in {"void", "claimed"} and cov.expires_on >= today:
                warranties_active += 1

    # Single round-trip computes both total subscription count and active trials due in 72h.
    subs = db.scalars(select(Subscription).where(Subscription.user_id == user.id)).all()
    total_subs = len(subs)
    trials_soon = 0
    risk_paise = 0
    for sub in subs:
        if sub.status == "trial_active":
            hrs = hours_remaining(sub.next_charge_at, ref_now)
            if 0 <= hrs <= 72:
                trials_soon += 1
                risk_paise += sub.renewal_amount_paise

    return DashboardSummary(
        returns_closing_soon=returns_closing_soon,
        warranties_active=warranties_active,
        trials_charging_soon=trials_soon,
        trial_amount_at_risk_paise=risk_paise,
        unread_notifications=unread,
        total_purchases=total_purchases,
        total_documents=total_documents,
        onboarding=OnboardingChecklist(
            has_purchase=total_purchases > 0,
            has_document=total_documents > 0,
            has_warranty=total_coverages > 0,
            has_subscription=total_subs > 0,
        ),
        ai_status={
            "llm_enabled": settings.llm_enabled,
            "llm_provider": settings.llm_provider or "heuristic_fallback",
            "embeddings_enabled": settings.embeddings_enabled,
            "ocr_available": is_ocr_available(settings),
            "email_enabled": settings.email_enabled,
        },
    )


def build_dashboard_bootstrap(
    db: Session,
    user: User,
    settings: Settings,
    *,
    now: datetime | None = None,
) -> DashboardBootstrapOut:
    """Returns summary, timeline, recent items, and subscriptions in 3 total DB queries."""
    ref_now = now or datetime.now(UTC)
    today = local_today(user.timezone, ref_now)

    total_documents, unread = db.execute(
        select(
            select(func.count(Document.id)).where(Document.user_id == user.id).scalar_subquery(),
            select(func.count(Notification.id))
            .where(Notification.user_id == user.id, Notification.is_read.is_(False))
            .scalar_subquery(),
        )
    ).one()
    total_documents = int(total_documents or 0)
    unread = int(unread or 0)

    items = (
        db.scalars(
            select(Item)
            .options(joinedload(Item.coverages))
            .where(Item.user_id == user.id, Item.archived_at.is_(None))
        )
        .unique()
        .all()
    )
    subs = db.scalars(
        select(Subscription)
        .where(Subscription.user_id == user.id)
        .order_by(Subscription.next_charge_at.asc())
    ).all()

    events: list[TimelineEvent] = []
    returns_closing_soon = 0
    warranties_active = 0
    total_coverages = 0
    source_map = {
        "document": "Document",
        "user_entered": "User entered",
        "manufacturer_confirmed": "Manufacturer",
    }

    for item in items:
        if item.return_deadline_date:
            diff = days_remaining(item.return_deadline_date, today)
            if 0 <= diff < 15:
                returns_closing_soon += 1
            urgency = classify_urgency_date(item.return_deadline_date, today)
            policy_label = (item.return_policy_type or "return").capitalize()
            events.append(
                TimelineEvent(
                    event_type="return",
                    target_id=item.id,
                    item_id=item.id,
                    title=f"{item.name} — {policy_label} window",
                    subtitle=item.merchant or item.brand or "Retailer policy",
                    deadline_date=item.return_deadline_date,
                    days_remaining=diff,
                    urgency=urgency,
                    status="expired" if diff < 0 else "active",
                    source_label="User entered" if not item.return_policy_source else "Policy note",
                    amount_paise=item.price_paise,
                    action_url=f"/purchases/{item.id}",
                )
            )
        total_coverages += len(item.coverages)
        for cov in item.coverages:
            if cov.status in {"void", "claimed"}:
                continue
            if cov.expires_on >= today:
                warranties_active += 1
            diff = days_remaining(cov.expires_on, today)
            urgency = classify_urgency_date(cov.expires_on, today)
            events.append(
                TimelineEvent(
                    event_type="warranty",
                    target_id=cov.id,
                    item_id=item.id,
                    title=f"{item.name} — {cov.part_name}",
                    subtitle=item.brand or item.merchant or "Component warranty",
                    deadline_date=cov.expires_on,
                    days_remaining=diff,
                    urgency=urgency,
                    status="expired" if diff < 0 else cov.status,
                    source_label=source_map.get(cov.source_type, cov.source_type),
                    amount_paise=None,
                    action_url=f"/purchases/{item.id}",
                )
            )

    trials_soon = 0
    risk_paise = 0
    serialized_subs: list[SubscriptionOut] = []
    for sub in subs:
        hrs = hours_remaining(sub.next_charge_at, ref_now)
        active = sub.status in {"trial_active", "paid_active"}
        high_risk = sub.status == "trial_active" and 0 <= hrs <= 72
        if high_risk:
            trials_soon += 1
            risk_paise += sub.renewal_amount_paise
        urgency = classify_urgency_datetime(sub.next_charge_at, ref_now) if active else "SAFE"
        serialized_subs.append(
            SubscriptionOut(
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
        )
        if active:
            label = "Trial renewal" if sub.status == "trial_active" else "Subscription charge"
            events.append(
                TimelineEvent(
                    event_type="subscription",
                    target_id=sub.id,
                    item_id=None,
                    title=f"{sub.service_name} — {label}",
                    subtitle=sub.payment_method,
                    deadline_at=sub.next_charge_at,
                    days_remaining=int(hrs // 24) if hrs >= 0 else -1,
                    hours_remaining=round(hrs, 1),
                    urgency=urgency,
                    status=sub.status,
                    source_label="Estimated renewal",
                    amount_paise=sub.renewal_amount_paise,
                    action_url="/subscriptions",
                )
            )

    events.sort(key=lambda e: deadline_sort_key(e.deadline_date, e.deadline_at, user.timezone))
    recent_sorted = sorted(items, key=lambda i: (i.purchase_date, i.created_at), reverse=True)[:4]

    summary = DashboardSummary(
        returns_closing_soon=returns_closing_soon,
        warranties_active=warranties_active,
        trials_charging_soon=trials_soon,
        trial_amount_at_risk_paise=risk_paise,
        unread_notifications=unread,
        total_purchases=len(items),
        total_documents=total_documents,
        onboarding=OnboardingChecklist(
            has_purchase=len(items) > 0,
            has_document=total_documents > 0,
            has_warranty=total_coverages > 0,
            has_subscription=len(subs) > 0,
        ),
        ai_status={
            "llm_enabled": settings.llm_enabled,
            "llm_provider": settings.llm_provider or "heuristic_fallback",
            "embeddings_enabled": settings.embeddings_enabled,
            "ocr_available": is_ocr_available(settings),
            "email_enabled": settings.email_enabled,
        },
    )
    return DashboardBootstrapOut(
        summary=summary,
        timeline=events,
        recent_items=[serialize_item(item, today) for item in recent_sorted],
        subscriptions=serialized_subs,
    )
