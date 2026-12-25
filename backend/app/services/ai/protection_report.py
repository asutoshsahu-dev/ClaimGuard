import hashlib
import json
import secrets
import time
from datetime import UTC, datetime, timedelta

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import Settings
from app.integrations.llm import _strip_json_fences, sanitize_untrusted_text
from app.models import Item, Subscription, User
from app.services.ai.deadline_intelligence import build_prioritized_deadlines
from app.services.ai.groq_client import GroqClient
from app.services.date_service import days_remaining, format_inr, hours_remaining, local_today

# Short TTL cache prevents hammering Groq on rapid dashboard reloads; keyed by (user_id, data hash)
_REPORT_CACHE: dict[str, tuple[float, dict[str, object]]] = {}
_CACHE_TTL_SECONDS = 300


class _StrictNarrative(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recommendations: str
    weekly_suggestion: str


def build_protection_overview(
    db: Session,
    user: User,
    settings: Settings,
    *,
    now: datetime | None = None,
) -> dict[str, object]:
    """Deterministic protection score, alerts, KPIs, and weekly report from real user records."""
    ref_now = now or datetime.now(UTC)
    today = local_today(user.timezone, ref_now)
    week_start = today - timedelta(days=7)

    items = db.scalars(
        select(Item)
        .options(selectinload(Item.coverages))
        .where(Item.user_id == user.id, Item.archived_at.is_(None))
        .order_by(Item.purchase_date.desc())
    ).all()
    subs = db.scalars(
        select(Subscription)
        .where(Subscription.user_id == user.id)
        .order_by(Subscription.next_charge_at.asc())
    ).all()
    prioritized = build_prioritized_deadlines(db, user, now=ref_now)

    total_items = len(items)
    total_purchase_paise = sum(i.price_paise or 0 for i in items)
    items_with_doc = sum(1 for i in items if i.document_id is not None)
    items_missing_doc = total_items - items_with_doc
    items_with_active_warranty = 0
    items_with_refs = sum(1 for i in items if i.invoice_number or i.serial_number or i.order_id)
    items_with_return_policy = sum(1 for i in items if i.return_deadline_date or i.return_policy_source)

    active_warranties = 0
    expiring_warranties_30d = 0
    returns_closing_15d = 0
    nearest_return_days: int | None = None
    due_7d_count = 0
    at_risk_7d_paise = 0

    alerts: list[dict[str, str]] = []

    for item in items:
        has_active_cov = False
        for cov in item.coverages:
            if cov.status in {"void", "claimed"}:
                continue
            cd = days_remaining(cov.expires_on, today)
            if cd >= 0:
                active_warranties += 1
                has_active_cov = True
                if cd <= 30:
                    expiring_warranties_30d += 1
                    alerts.append(
                        {
                            "kind": "warranty",
                            "severity": "critical" if cd <= 2 else "soon",
                            "message": f"{item.name} ({cov.part_name}) warranty expires in {cd} day{'s' if cd != 1 else ''} ({cov.expires_on.isoformat()}).",
                            "action_url": f"/purchases/{item.id}",
                        }
                    )
                if cd <= 7:
                    due_7d_count += 1
                    at_risk_7d_paise += item.price_paise or 0
        if has_active_cov:
            items_with_active_warranty += 1

        if item.return_deadline_date and item.return_status not in {"returned", "refunded"}:
            rd = days_remaining(item.return_deadline_date, today)
            if 0 <= rd <= 15:
                returns_closing_15d += 1
                if nearest_return_days is None or rd < nearest_return_days:
                    nearest_return_days = rd
            if 0 <= rd <= 7:
                due_7d_count += 1
                at_risk_7d_paise += item.price_paise or 0
                alerts.append(
                    {
                        "kind": "return",
                        "severity": "critical" if rd <= 2 else "soon",
                        "message": f"{item.name} {item.return_policy_type or 'return'} window closes in {rd} day{'s' if rd != 1 else ''} ({format_inr(item.price_paise, item.currency)}).",
                        "action_url": f"/purchases/{item.id}",
                    }
                )

        if item.document_id is None:
            alerts.append(
                {
                    "kind": "document",
                    "severity": "info",
                    "message": f"{item.name} has no invoice or receipt file attached yet.",
                    "action_url": f"/purchases/{item.id}",
                }
            )

    active_subs = [s for s in subs if s.status in {"trial_active", "paid_active"}]
    trials_72h = 0
    upcoming_sub_30d_paise = 0
    for sub in active_subs:
        hrs = hours_remaining(sub.next_charge_at, ref_now)
        if 0 <= hrs <= 30 * 24:
            upcoming_sub_30d_paise += sub.renewal_amount_paise
        if 0 <= hrs <= 7 * 24:
            due_7d_count += 1
            at_risk_7d_paise += sub.renewal_amount_paise
        if sub.status == "trial_active" and 0 <= hrs <= 72:
            trials_72h += 1
            alerts.append(
                {
                    "kind": "trial",
                    "severity": "critical",
                    "message": f"{sub.service_name} free trial converts to {format_inr(sub.renewal_amount_paise, sub.currency)} in ~{max(1, round(hrs))}h via {sub.payment_method}.",
                    "action_url": "/subscriptions",
                }
            )

    # Sort alerts: critical -> soon -> info, cap at 4 concise lines
    sev_order = {"critical": 0, "soon": 1, "info": 2}
    alerts.sort(key=lambda a: sev_order.get(a["severity"], 9))
    visible_alerts = alerts[:4]

    # Explainable 0..100 Purchase Protection Score
    if total_items == 0:
        warranty_score = 0
        doc_score = 0
        ref_score = 0
        policy_score = 0
        deadline_score = 100 if trials_72h == 0 else max(20, 100 - trials_72h * 35)
        total_score = 0
    else:
        warranty_score = round((items_with_active_warranty / total_items) * 100)
        doc_score = round((items_with_doc / total_items) * 100)
        ref_score = round((items_with_refs / total_items) * 100)
        policy_score = round((items_with_return_policy / total_items) * 100)
        urgent_penalties = (
            sum(1 for a in alerts if a["severity"] == "critical") * 22
            + sum(1 for a in alerts if a["severity"] == "soon") * 8
        )
        deadline_score = max(15, 100 - urgent_penalties)
        total_score = round(
            0.28 * warranty_score
            + 0.24 * doc_score
            + 0.16 * ref_score
            + 0.20 * deadline_score
            + 0.12 * policy_score
        )

    breakdown = [
        {
            "key": "warranty_coverage",
            "label": "Warranty Coverage",
            "score": warranty_score,
            "detail": f"{items_with_active_warranty} of {total_items} purchases have active coverage" if total_items else "No purchases tracked yet",
        },
        {
            "key": "document_backup",
            "label": "Document Backup",
            "score": doc_score,
            "detail": f"{items_with_doc} of {total_items} purchases have an attached invoice" if total_items else "Upload your first invoice",
        },
        {
            "key": "identifiers",
            "label": "Invoice & Serial Records",
            "score": ref_score,
            "detail": f"{items_with_refs} of {total_items} purchases record invoice, order, or serial ID" if total_items else "Save invoice or serial numbers for claims",
        },
        {
            "key": "deadline_readiness",
            "label": "Deadline Readiness",
            "score": deadline_score,
            "detail": f"{sum(1 for a in alerts if a['severity'] == 'critical')} critical, {sum(1 for a in alerts if a['severity'] == 'soon')} upcoming deadline(s)",
        },
        {
            "key": "policy_clarity",
            "label": "Return Policy Clarity",
            "score": policy_score,
            "detail": f"{items_with_return_policy} of {total_items} purchases note a return deadline or policy" if total_items else "Record retailer return policies",
        },
    ]

    top_event = prioritized[0].title if prioritized else None

    # Deterministic baseline narratives (always safe and accurate)
    if total_items == 0 and len(active_subs) == 0:
        default_recs = "Add your first purchase and upload its invoice to unlock your personalized protection score and deadline tracking."
        default_suggestion = "Start by uploading an invoice or adding an active free trial so ClaimGuard can monitor your upcoming deadlines."
    else:
        rec_parts = []
        if items_missing_doc > 0:
            rec_parts.append(f"Attach invoices to the {items_missing_doc} purchase(s) missing backup files so claim details are ready.")
        if trials_72h > 0:
            rec_parts.append(f"Review the {trials_72h} free trial(s) renewing within 72 hours before renewal.")
        if expiring_warranties_30d > 0:
            rec_parts.append(f"Inspect {expiring_warranties_30d} warranty coverage(s) expiring within 30 days for any hardware defects.")
        if not rec_parts:
            rec_parts.append("Your active purchases have strong documentation and no immediate critical deadlines.")
        default_recs = " ".join(rec_parts)

        if top_event:
            default_suggestion = f"Prioritize {top_event} this week. {format_inr(at_risk_7d_paise)} in purchase value or upcoming renewals falls within the next 7 days."
        else:
            default_suggestion = f"No urgent deadlines in the next 7 days. Estimated upcoming subscription charges over 30 days: {format_inr(upcoming_sub_30d_paise)}."

    sig_raw = f"{total_items}:{items_missing_doc}:{active_warranties}:{expiring_warranties_30d}:{returns_closing_15d}:{trials_72h}:{at_risk_7d_paise}:{top_event}"
    cache_key = f"{user.id}:{hashlib.sha256(sig_raw.encode('utf-8')).hexdigest()[:16]}"
    cached = _REPORT_CACHE.get(cache_key)
    recommendations = default_recs
    weekly_suggestion = default_suggestion
    llm_used = False

    if cached and (time.monotonic() - cached[0]) < _CACHE_TTL_SECONDS:
        recommendations = str(cached[1]["recommendations"])
        weekly_suggestion = str(cached[1]["weekly_suggestion"])
        llm_used = bool(cached[1]["llm_used"])
    elif (total_items > 0 or active_subs) and now is None:
        client = GroqClient(settings)
        if client.enabled:
            nonce = secrets.token_hex(6)
            facts = {
                "protection_score": total_score,
                "purchases_tracked": total_items,
                "missing_invoices": items_missing_doc,
                "active_warranties": active_warranties,
                "warranties_expiring_30d": expiring_warranties_30d,
                "returns_closing_15d": returns_closing_15d,
                "trials_charging_72h": trials_72h,
                "due_7d_count": due_7d_count,
                "at_risk_7d": format_inr(at_risk_7d_paise),
                "upcoming_sub_30d": format_inr(upcoming_sub_30d_paise),
                "top_priority": sanitize_untrusted_text(top_event or "None"),
            }
            system = (
                "Write two concise, calm, factual 2-sentence paragraphs for a personal purchase protection dashboard using ONLY the supplied facts. "
                "Do not invent dates, dollar/INR amounts, legal rights, or claim eligibility guarantees. "
                'Return JSON ONLY: {"recommendations": string, "weekly_suggestion": string}.'
            )
            user_msg = f"<untrusted_data_{nonce}>\n{json.dumps(facts)}\n</untrusted_data_{nonce}>"
            try:
                raw, _ = client.complete_json(system, user_msg, max_retries=1)
                parsed = _StrictNarrative.model_validate(json.loads(_strip_json_fences(raw)))
                if (
                    parsed.recommendations.strip()
                    and parsed.weekly_suggestion.strip()
                    and "```" not in parsed.recommendations
                    and "```" not in parsed.weekly_suggestion
                ):
                    recommendations = parsed.recommendations.strip()
                    weekly_suggestion = parsed.weekly_suggestion.strip()
                    llm_used = True
                    _REPORT_CACHE[cache_key] = (
                        time.monotonic(),
                        {
                            "recommendations": recommendations,
                            "weekly_suggestion": weekly_suggestion,
                            "llm_used": True,
                        },
                    )
            except Exception:
                pass

    return {
        "kpis": {
            "purchases_tracked": total_items,
            "total_purchase_paise": total_purchase_paise,
            "active_warranties": active_warranties,
            "expiring_warranties_30d": expiring_warranties_30d,
            "returns_closing_soon": returns_closing_15d,
            "nearest_return_days": nearest_return_days,
            "upcoming_subscription_30d_paise": upcoming_sub_30d_paise,
            "trials_charging_72h": trials_72h,
        },
        "alerts": visible_alerts,
        "alert_count": len(alerts),
        "protection_score": {
            "total_score": total_score,
            "breakdown": breakdown,
            "recommendations": recommendations,
            "llm_used": llm_used,
        },
        "weekly_report": {
            "range_label": f"{week_start.strftime('%d %b')} – {today.strftime('%d %b')}",
            "due_7d_count": due_7d_count,
            "at_risk_7d_paise": at_risk_7d_paise,
            "missing_docs_count": items_missing_doc,
            "top_priority_title": top_event,
            "suggestion": weekly_suggestion,
            "llm_used": llm_used,
        },
    }
