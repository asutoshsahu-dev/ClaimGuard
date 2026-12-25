import json
import secrets
from collections import defaultdict
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.integrations.llm import _strip_json_fences, sanitize_untrusted_text
from app.models import Subscription, User
from app.services.ai.groq_client import GroqClient
from app.services.date_service import format_inr, hours_remaining


class _StrictSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    summary: str


def _monthly_equivalent_paise(sub: Subscription) -> int:
    if sub.billing_cycle == "monthly":
        return sub.renewal_amount_paise
    if sub.billing_cycle == "quarterly":
        return round(sub.renewal_amount_paise / 3)
    if sub.billing_cycle == "yearly":
        return round(sub.renewal_amount_paise / 12)
    return 0


def analyze_subscriptions(db: Session, user: User, settings: Settings) -> dict[str, object]:
    """Deterministic subscription spend/risk math + optional grounded natural-language summary."""
    now = datetime.now(UTC)
    subs = db.scalars(
        select(Subscription)
        .where(Subscription.user_id == user.id)
        .order_by(Subscription.next_charge_at.asc())
    ).all()

    active = [s for s in subs if s.status in {"trial_active", "paid_active"}]
    trials_soon = [
        s for s in active if s.status == "trial_active" and 0 <= hours_remaining(s.next_charge_at, now) <= 168
    ]
    monthly_total_paise = sum(_monthly_equivalent_paise(s) for s in active if s.status == "paid_active")
    annual_total_paise = monthly_total_paise * 12
    upcoming_30d_paise = sum(
        s.renewal_amount_paise for s in active if 0 <= hours_remaining(s.next_charge_at, now) <= 30 * 24
    )

    by_key: dict[str, list[Subscription]] = defaultdict(list)
    for s in active:
        key = "".join(ch for ch in s.service_name.lower() if ch.isalnum())[:12]
        if key:
            by_key[key].append(s)
    duplicates = [
        {
            "group_label": group[0].service_name,
            "count": len(group),
            "services": [g.service_name for g in group],
        }
        for group in by_key.values()
        if len(group) > 1
    ]

    summary_lines = [
        f"You have {len(active)} active plan(s) ({len(trials_soon)} free trial(s) charging within 7 days).",
        f"Estimated recurring spend: {format_inr(monthly_total_paise)}/month ({format_inr(annual_total_paise)}/year).",
        f"Estimated charges in the next 30 days (including active trials): {format_inr(upcoming_30d_paise)}.",
    ]
    if duplicates:
        summary_lines.append(
            f"Found {len(duplicates)} similar-looking active entry group(s) worth reviewing."
        )
    fallback_summary = " ".join(summary_lines)
    llm_used = False

    client = GroqClient(settings)
    if client.enabled and active:
        nonce = secrets.token_hex(6)
        facts = [
            f"- {sanitize_untrusted_text(s.service_name)} | status={s.status} | cycle={s.billing_cycle} | "
            f"est={format_inr(s.renewal_amount_paise, s.currency)} | hrs_until={round(hours_remaining(s.next_charge_at, now))}"
            for s in active[:20]
        ]
        system = (
            "Summarize the user's subscription commitments in 2-3 calm, factual sentences using ONLY the supplied figures. "
            "Never assume whether the user actually uses a service, and never invent numbers or advise cancelling specific vendors. "
            'Return JSON ONLY: {"summary": string}.'
        )
        user_msg = (
            f"<untrusted_data_{nonce}>\n"
            f"monthly_est={format_inr(monthly_total_paise)}\n"
            f"annual_est={format_inr(annual_total_paise)}\n"
            f"next_30d_est={format_inr(upcoming_30d_paise)}\n"
            f"trials_7d={len(trials_soon)}\n"
            + "\n".join(facts)
            + f"\n</untrusted_data_{nonce}>"
        )
        try:
            raw, _ = client.complete_json(system, user_msg, max_retries=1)
            parsed = _StrictSummary.model_validate(json.loads(_strip_json_fences(raw)))
            if parsed.summary.strip() and "```" not in parsed.summary:
                fallback_summary = parsed.summary.strip()
                llm_used = True
        except Exception:
            pass

    return {
        "active_count": len(active),
        "trials_charging_within_7d": len(trials_soon),
        "monthly_recurring_paise": monthly_total_paise,
        "annual_recurring_paise": annual_total_paise,
        "upcoming_30d_paise": upcoming_30d_paise,
        "duplicate_candidates": duplicates,
        "trial_alerts": [
            {
                "id": str(s.id),
                "service_name": s.service_name,
                "hours_remaining": round(hours_remaining(s.next_charge_at, now), 1),
                "renewal_amount_paise": s.renewal_amount_paise,
                "payment_method": s.payment_method,
            }
            for s in trials_soon
        ],
        "summary": fallback_summary,
        "llm_used": llm_used,
        "notice": "Renewal totals are estimates calculated from saved records. ClaimGuard does not detect actual app usage or cancel plans on your behalf.",
    }
