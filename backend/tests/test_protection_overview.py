from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from tests.conftest import make_minimal_pdf, register_and_headers


def test_protection_overview_calculates_real_score_alerts_and_report(client: TestClient) -> None:
    headers = register_and_headers(client, "prot@example.com", "Protect User")

    # Empty state: setup mode with N/A scores, never awarding 100 points for zero deadlines
    empty = client.get("/api/v1/dashboard/protection-overview", headers=headers).json()
    assert empty["kpis"]["purchases_tracked"] == 0
    assert empty["kpis"]["active_subscriptions_count"] == 0
    assert empty["protection_score"]["status"] == "setup"
    assert empty["protection_score"]["total_score"] is None
    assert len(empty["protection_score"]["breakdown"]) == 5
    assert all(c["score"] is None for c in empty["protection_score"]["breakdown"])
    assert empty["weekly_report"]["has_records"] is False
    assert empty["alerts"] == []

    # Subscription-only account (still no purchases): setup status, has_records True
    client.post(
        "/api/v1/subscriptions",
        headers=headers,
        json={
            "service_name": "StreamTrial",
            "payment_method": "UPI Autopay",
            "billing_cycle": "trial",
            "next_charge_at": (datetime.now(UTC) + timedelta(hours=24)).isoformat(),
            "renewal_amount_paise": 49900,
            "status": "trial_active",
        },
    )
    sub_only = client.get("/api/v1/dashboard/protection-overview", headers=headers).json()
    assert sub_only["kpis"]["active_subscriptions_count"] == 1
    assert sub_only["protection_score"]["status"] == "setup"
    assert sub_only["protection_score"]["total_score"] is None
    assert all(c["score"] is None for c in sub_only["protection_score"]["breakdown"])
    assert sub_only["weekly_report"]["has_records"] is True

    # Add backed purchase with no return policy or deadlines first to verify partial N/A normalization
    today = datetime.now(UTC).date()
    pdf = make_minimal_pdf([["Invoice No: PR-100", "Grand Total: INR 15,000"]])
    doc = client.post(
        "/api/v1/documents",
        headers=headers,
        files={"file": ("pr100.pdf", pdf, "application/pdf")},
    ).json()
    client.post(
        "/api/v1/items",
        headers=headers,
        json={
            "name": "Wireless Monitor",
            "purchase_date": (today - timedelta(days=3)).isoformat(),
            "return_deadline_date": (today + timedelta(days=1)).isoformat(),
            "return_policy_type": "return",
            "price_paise": 1500000,
            "invoice_number": "PR-100",
            "document_id": doc["id"],
            "coverages": [
                {
                    "part_name": "Panel",
                    "coverage_start_date": (today - timedelta(days=3)).isoformat(),
                    "duration_months": 24,
                }
            ],
        },
    )

    ov = client.get("/api/v1/dashboard/protection-overview", headers=headers).json()
    assert ov["kpis"]["purchases_tracked"] == 1
    assert ov["kpis"]["active_warranties"] == 1
    assert ov["kpis"]["returns_closing_soon"] == 1
    assert ov["kpis"]["trials_charging_72h"] == 1
    assert ov["kpis"]["active_subscriptions_count"] == 1
    assert ov["kpis"]["upcoming_subscription_30d_paise"] == 49900
    assert ov["protection_score"]["status"] == "scored"
    breakdown = ov["protection_score"]["breakdown"]
    assert len(breakdown) == 5
    # Verify weighted average matches total_score exactly
    scored = [c for c in breakdown if c["score"] is not None]
    expected_total = round(sum(c["score"] * c["weight"] for c in scored) / sum(c["weight"] for c in scored))
    assert ov["protection_score"]["total_score"] == expected_total
    assert ov["protection_score"]["narrative_source"] in {"ai", "rules"}
    assert ov["weekly_report"]["has_records"] is True
    assert ov["weekly_report"]["due_7d_count"] >= 2
    assert any(a["kind"] == "return" for a in ov["alerts"])
    assert any(a["kind"] == "trial" for a in ov["alerts"])


def test_protection_score_marks_deadline_readiness_na_when_no_deadlines(client: TestClient) -> None:
    headers = register_and_headers(client, "nodl@example.com", "No Deadline User")
    today = datetime.now(UTC).date()
    client.post(
        "/api/v1/items",
        headers=headers,
        json={
            "name": "Cast Iron Pan",
            "purchase_date": today.isoformat(),
            "price_paise": 250000,
        },
    )
    ov = client.get("/api/v1/dashboard/protection-overview", headers=headers).json()
    assert ov["protection_score"]["status"] == "scored"
    by_key = {c["key"]: c for c in ov["protection_score"]["breakdown"]}
    assert by_key["deadline_readiness"]["score"] is None
    assert by_key["warranty_coverage"]["score"] == 0
    assert ov["protection_score"]["total_score"] == 0
    assert "N/A" in ov["protection_score"]["calculation_note"]
