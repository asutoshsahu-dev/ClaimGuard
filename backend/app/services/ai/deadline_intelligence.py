from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Item, Notification, Subscription, User
from app.services.date_service import days_remaining, format_inr, hours_remaining, local_today

PriorityLevel = Literal["CRITICAL", "HIGH", "MEDIUM", "LOW", "COMPLETED"]


@dataclass
class PrioritizedEvent:
    event_type: str
    target_id: str
    item_id: str | None
    title: str
    deadline_date: str | None
    deadline_at: str | None
    days_remaining: int | None
    hours_remaining: float | None
    amount_paise: int | None
    priority_score: int
    priority_level: PriorityLevel
    reasons: list[str]
    action_url: str


def _score_to_level(score: int, completed: bool = False) -> PriorityLevel:
    if completed:
        return "COMPLETED"
    if score >= 80:
        return "CRITICAL"
    if score >= 60:
        return "HIGH"
    if score >= 35:
        return "MEDIUM"
    return "LOW"


def build_prioritized_deadlines(
    db: Session,
    user: User,
    *,
    now: datetime | None = None,
) -> list[PrioritizedEvent]:
    """Deterministic explainable priority scoring (0..100). Never delegates arithmetic to an LLM."""
    ref_now = now or datetime.now(UTC)
    today = local_today(user.timezone, ref_now)

    sent_targets = {
        (row.target_type, str(row.target_id))
        for row in db.scalars(select(Notification).where(Notification.user_id == user.id)).all()
    }

    events: list[PrioritizedEvent] = []
    items = db.scalars(
        select(Item)
        .options(selectinload(Item.coverages))
        .where(Item.user_id == user.id, Item.archived_at.is_(None))
    ).all()

    for item in items:
        if item.return_deadline_date:
            diff = days_remaining(item.return_deadline_date, today)
            done = item.return_status in {"returned", "refunded"}
            if diff >= -2 or done:
                reasons: list[str] = []
                score = 20
                if done:
                    score = 0
                    reasons.append(f"Return marked {item.return_status.replace('_', ' ')}.")
                else:
                    if diff < 0:
                        score = 10
                        reasons.append(f"Return deadline passed {abs(diff)} day(s) ago.")
                    elif diff <= 1:
                        score += 65
                        reasons.append("Return window closes within 24–48 hours.")
                    elif diff <= 7:
                        score += 45
                        reasons.append(f"Only {diff} days left to return.")
                    elif diff <= 15:
                        score += 25
                        reasons.append(f"{diff} days remaining in return window.")
                    if (item.price_paise or 0) >= 500_000:
                        score += 15
                        reasons.append(f"High value at stake ({format_inr(item.price_paise, item.currency)}).")
                    elif (item.price_paise or 0) >= 100_000:
                        score += 8
                    if not item.document_id:
                        score += 5
                        reasons.append("Invoice document is not attached yet.")
                    if ("return", str(item.id)) in sent_targets:
                        reasons.append("Reminder already queued.")
                score = max(0, min(100, score))
                events.append(
                    PrioritizedEvent(
                        event_type="return",
                        target_id=str(item.id),
                        item_id=str(item.id),
                        title=f"{item.name} — Return window",
                        deadline_date=item.return_deadline_date.isoformat(),
                        deadline_at=None,
                        days_remaining=diff,
                        hours_remaining=None,
                        amount_paise=item.price_paise,
                        priority_score=score,
                        priority_level=_score_to_level(score, completed=done),
                        reasons=reasons,
                        action_url=f"/purchases/{item.id}",
                    )
                )

        for cov in item.coverages:
            if cov.status in {"void", "claimed"}:
                continue
            diff = days_remaining(cov.expires_on, today)
            if diff < -7:
                continue
            reasons = []
            score = 15
            if diff < 0:
                score = 5
                reasons.append(f"Warranty expired {abs(diff)} day(s) ago.")
            elif diff <= 2:
                score += 65
                reasons.append("Warranty expires within 48 hours.")
            elif diff <= 15:
                score += 45
                reasons.append(f"Warranty expires in {diff} days.")
            elif diff <= 30:
                score += 28
                reasons.append(f"Warranty expires in {diff} days.")
            else:
                reasons.append(f"{diff} days of coverage remaining.")
            if (item.price_paise or 0) >= 2_500_000:
                score += 12
                reasons.append(f"High-value purchase ({format_inr(item.price_paise, item.currency)}).")
            if not item.serial_number:
                score += 5
                reasons.append("Serial number not recorded.")
            if not item.document_id:
                score += 5
                reasons.append("Supporting invoice missing.")
            score = max(0, min(100, score))
            events.append(
                PrioritizedEvent(
                    event_type="warranty",
                    target_id=str(cov.id),
                    item_id=str(item.id),
                    title=f"{item.name} — {cov.part_name}",
                    deadline_date=cov.expires_on.isoformat(),
                    deadline_at=None,
                    days_remaining=diff,
                    hours_remaining=None,
                    amount_paise=item.price_paise,
                    priority_score=score,
                    priority_level=_score_to_level(score, completed=False),
                    reasons=reasons,
                    action_url=f"/purchases/{item.id}",
                )
            )

    subs = db.scalars(
        select(Subscription).where(
            Subscription.user_id == user.id,
            Subscription.status.in_(("trial_active", "paid_active")),
        )
    ).all()
    for sub in subs:
        hrs = hours_remaining(sub.next_charge_at, ref_now)
        if hrs < -24:
            continue
        reasons = []
        score = 20
        if sub.status == "trial_active":
            score += 15
            reasons.append("Free trial converting to a paid renewal.")
        if hrs <= 48:
            score += 55
            reasons.append(f"Charges in ~{max(1, round(hrs))} hour(s).")
        elif hrs <= 72:
            score += 42
            reasons.append("Charges within 72 hours.")
        elif hrs <= 168:
            score += 28
            reasons.append(f"Charges in {max(1, round(hrs / 24))} day(s).")
        if sub.renewal_amount_paise >= 100_000:
            score += 10
            reasons.append(f"Estimated debit {format_inr(sub.renewal_amount_paise, sub.currency)}.")
        score = max(0, min(100, score))
        events.append(
            PrioritizedEvent(
                event_type="subscription",
                target_id=str(sub.id),
                item_id=None,
                title=f"{sub.service_name} — {'Trial renewal' if sub.status == 'trial_active' else 'Subscription charge'}",
                deadline_date=None,
                deadline_at=sub.next_charge_at.isoformat(),
                days_remaining=int(hrs // 24) if hrs >= 0 else -1,
                hours_remaining=round(hrs, 1),
                amount_paise=sub.renewal_amount_paise,
                priority_score=score,
                priority_level=_score_to_level(score, completed=False),
                reasons=reasons,
                action_url="/subscriptions",
            )
        )

    events.sort(key=lambda e: (-e.priority_score, e.days_remaining if e.days_remaining is not None else 9999))
    return events
