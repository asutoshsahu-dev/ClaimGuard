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
    active_subscriptions_count = len(active_subs)
    trials_72h = 0
    upcoming_sub_30d_paise = 0
    upcoming_sub_7d_paise = 0
    upcoming_sub_count_30d = 0
    for sub in active_subs:
        hrs = hours_remaining(sub.next_charge_at, ref_now)
        if 0 <= hrs <= 30 * 24:
            upcoming_sub_30d_paise += sub.renewal_amount_paise
            upcoming_sub_count_30d += 1
        if 0 <= hrs <= 7 * 24:
            due_7d_count += 1
            at_risk_7d_paise += sub.renewal_amount_paise
            upcoming_sub_7d_paise += sub.renewal_amount_paise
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

    open_return_deadlines = sum(
        1 for i in items if i.return_deadline_date and i.return_status not in {"returned", "refunded"}
    )
    tracked_deadlines_count = active_warranties + open_return_deadlines + active_subscriptions_count
    critical_alert_count = sum(1 for a in alerts if a["severity"] == "critical")
    soon_alert_count = sum(1 for a in alerts if a["severity"] == "soon")

    # Explainable Protection Score — never award 100 when no data exists
    if total_items == 0:
        score_status = "setup"
        warranty_score: int | None = None
        doc_score: int | None = None
        ref_score: int | None = None
        deadline_score: int | None = None
        policy_score: int | None = None
        total_score: int | None = None
        deadline_detail = (
            f"{active_subscriptions_count} active subscription deadline(s) tracked; add a purchase to enable scoring"
            if active_subscriptions_count > 0
            else "No deadlines recorded yet"
        )
    else:
        score_status = "scored"
        warranty_score = round((items_with_active_warranty / total_items) * 100)
        doc_score = round((items_with_doc / total_items) * 100)
        ref_score = round((items_with_refs / total_items) * 100)
        policy_score = round((items_with_return_policy / total_items) * 100)
        if tracked_deadlines_count == 0:
            deadline_score = None
            deadline_detail = "No active return, warranty, or subscription deadlines recorded"
        else:
            urgent_penalties = critical_alert_count * 22 + soon_alert_count * 8
            deadline_score = max(15, 100 - urgent_penalties)
            deadline_detail = (
                f"{critical_alert_count} critical, {soon_alert_count} upcoming "
                f"across {tracked_deadlines_count} tracked deadline(s)"
            )

    breakdown: list[dict[str, object]] = [
        {
            "key": "warranty_coverage",
            "label": "Warranty Coverage",
            "weight": 28,
            "score": warranty_score,
            "detail": (
                f"{items_with_active_warranty} of {total_items} purchases have active coverage"
                if total_items
                else "Insufficient data — add a purchase"
            ),
        },
        {
            "key": "document_backup",
            "label": "Document Backup",
            "weight": 24,
            "score": doc_score,
            "detail": (
                f"{items_with_doc} of {total_items} purchases have an attached invoice"
                if total_items
                else "Insufficient data — upload an invoice"
            ),
        },
        {
            "key": "identifiers",
            "label": "Invoice & Serial Records",
            "weight": 16,
            "score": ref_score,
            "detail": (
                f"{items_with_refs} of {total_items} purchases record invoice, order, or serial ID"
                if total_items
                else "Insufficient data — save invoice or serial IDs"
            ),
        },
        {
            "key": "deadline_readiness",
            "label": "Deadline Readiness",
            "weight": 20,
            "score": deadline_score,
            "detail": deadline_detail,
        },
        {
            "key": "policy_clarity",
            "label": "Return Policy Clarity",
            "weight": 12,
            "score": policy_score,
            "detail": (
                f"{items_with_return_policy} of {total_items} purchases note a return deadline or policy"
                if total_items
                else "Insufficient data — record return policies"
            ),
        },
    ]

    if score_status == "scored":
        scored_components = [c for c in breakdown if c["score"] is not None]
        weight_sum = sum(int(c["weight"]) for c in scored_components)
        total_score = (
            round(sum(int(c["score"]) * int(c["weight"]) for c in scored_components) / weight_sum)
            if weight_sum > 0
            else None
        )
        excluded = [str(c["label"]) for c in breakdown if c["score"] is None]
        calculation_note = (
            "Weighted average of active components: Warranty Coverage (28%), Document Backup (24%), "
            "Deadline Readiness (20%), Invoice & Serial Records (16%), Return Policy Clarity (12%)."
            + (
                f" Insufficient-data components ({', '.join(excluded)}) are marked N/A and remaining weights are re-normalized."
                if excluded
                else ""
            )
        )
    else:
        calculation_note = (
            "A score is calculated only after at least one purchase is recorded. "
            "Components with insufficient data are marked N/A instead of awarding automatic points."
        )

    has_records = total_items > 0 or active_subscriptions_count > 0
    top_event = prioritized[0].title if prioritized else None

    # Deterministic factual summaries derived strictly from DB records
    if not has_records:
        score_factual_summary = "No purchases or subscriptions recorded yet."
        weekly_factual_summary = "No purchases or active subscriptions are tracked for this 7-day window."
        default_recs = "Add your first purchase and upload its invoice to unlock your personalized protection score and deadline tracking."
        default_suggestion = "Start by uploading an invoice or adding an active free trial so ClaimGuard can monitor your upcoming deadlines."
    else:
        score_factual_summary = (
            f"{total_items} purchase(s) tracked, {items_with_active_warranty} with active warranties, "
            f"{items_with_doc} with attached documents, and {items_missing_doc} missing backup files."
            if total_items > 0
            else f"0 purchases tracked and {active_subscriptions_count} active subscription(s) monitored."
        )
        weekly_factual_summary = (
            f"{due_7d_count} deadline(s) due within 7 days"
            + (f" ({format_inr(at_risk_7d_paise)} associated value)." if at_risk_7d_paise > 0 else ".")
            + f" {expiring_warranties_30d} warranty coverage(s) expiring within 30 days, "
            f"{items_missing_doc} purchase(s) missing documents, and {upcoming_sub_count_30d} subscription renewal(s) in 30 days"
            + (f" ({format_inr(upcoming_sub_30d_paise)})." if upcoming_sub_30d_paise > 0 else ".")
        )
        rec_parts = []
        if total_items == 0:
            rec_parts.append("Add a purchase record to calculate your Purchase Protection Score.")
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
            default_suggestion = (
                f"Prioritize {top_event} this week."
                + (
                    f" {format_inr(at_risk_7d_paise)} in purchase value or upcoming renewals falls within the next 7 days."
                    if at_risk_7d_paise > 0
                    else ""
                )
            )
        else:
            default_suggestion = (
                f"No urgent deadlines in the next 7 days. Estimated upcoming subscription charges over 30 days: {format_inr(upcoming_sub_30d_paise)}."
                if upcoming_sub_30d_paise > 0
                else "No urgent deadlines in the next 7 days and no subscription charges scheduled over the next 30 days."
            )

    sig_raw = (
        f"{total_items}:{total_score}:{items_missing_doc}:{active_warranties}:{expiring_warranties_30d}:"
        f"{returns_closing_15d}:{active_subscriptions_count}:{trials_72h}:{due_7d_count}:{at_risk_7d_paise}:"
        f"{upcoming_sub_30d_paise}:{top_event}"
    )
    cache_key = f"{user.id}:{hashlib.sha256(sig_raw.encode('utf-8')).hexdigest()[:16]}"
    cached = _REPORT_CACHE.get(cache_key)
    recommendations = default_recs
    weekly_suggestion = default_suggestion
    llm_used = False

    if cached and (time.monotonic() - cached[0]) < _CACHE_TTL_SECONDS:
        recommendations = str(cached[1]["recommendations"])
        weekly_suggestion = str(cached[1]["weekly_suggestion"])
        llm_used = bool(cached[1]["llm_used"])
    elif has_records and now is None:
        client = GroqClient(settings)
        if client.enabled:
            nonce = secrets.token_hex(6)
            facts = {
                "protection_score": total_score if total_score is not None else "N/A (no purchases yet)",
                "purchases_tracked": total_items,
                "missing_invoices": items_missing_doc,
                "active_warranties": active_warranties,
                "warranties_expiring_30d": expiring_warranties_30d,
                "returns_closing_15d": returns_closing_15d,
                "active_subscriptions": active_subscriptions_count,
                "trials_charging_72h": trials_72h,
                "due_7d_count": due_7d_count,
                "at_risk_7d": format_inr(at_risk_7d_paise) if at_risk_7d_paise > 0 else "None",
                "upcoming_sub_30d": format_inr(upcoming_sub_30d_paise) if upcoming_sub_30d_paise > 0 else "None",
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

    narrative_source = "ai" if llm_used else "rules"
    return {
        "kpis": {
            "purchases_tracked": total_items,
            "total_purchase_paise": total_purchase_paise,
            "active_warranties": active_warranties,
            "expiring_warranties_30d": expiring_warranties_30d,
            "returns_closing_soon": returns_closing_15d,
            "nearest_return_days": nearest_return_days,
            "active_subscriptions_count": active_subscriptions_count,
            "upcoming_subscription_30d_paise": upcoming_sub_30d_paise,
            "upcoming_sub_count_30d": upcoming_sub_count_30d,
            "trials_charging_72h": trials_72h,
        },
        "alerts": visible_alerts,
        "alert_count": len(alerts),
        "protection_score": {
            "status": score_status,
            "total_score": total_score,
            "breakdown": breakdown,
            "calculation_note": calculation_note,
            "factual_summary": score_factual_summary,
            "recommendations": recommendations,
            "narrative_source": narrative_source,
            "llm_used": llm_used,
        },
        "weekly_report": {
            "has_records": has_records,
            "range_label": f"{week_start.strftime('%d %b')} – {today.strftime('%d %b')}",
            "due_7d_count": due_7d_count,
            "at_risk_7d_paise": at_risk_7d_paise,
            "missing_docs_count": items_missing_doc,
            "expiring_warranties_30d": expiring_warranties_30d,
            "upcoming_sub_7d_paise": upcoming_sub_7d_paise,
            "upcoming_sub_30d_paise": upcoming_sub_30d_paise,
            "upcoming_sub_count_30d": upcoming_sub_count_30d,
            "top_priority_title": top_event,
            "factual_summary": weekly_factual_summary,
            "suggestion": weekly_suggestion,
            "narrative_source": narrative_source,
            "llm_used": llm_used,
        },
    }
