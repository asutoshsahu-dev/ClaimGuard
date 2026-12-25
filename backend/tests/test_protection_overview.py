from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from tests.conftest import make_minimal_pdf, register_and_headers


def test_protection_overview_calculates_real_score_alerts_and_report(client: TestClient) -> None:
    headers = register_and_headers(client, "prot@example.com", "Protect User")

    # Empty state: zeroed honestly, never faked
    empty = client.get("/api/v1/dashboard/protection-overview", headers=headers).json()
    assert empty["kpis"]["purchases_tracked"] == 0
    assert empty["protection_score"]["total_score"] == 0
    assert empty["alerts"] == []

    # Add backed purchase + urgent return + 48h trial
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

    ov = client.get("/api/v1/dashboard/protection-overview", headers=headers).json()
    assert ov["kpis"]["purchases_tracked"] == 1
    assert ov["kpis"]["active_warranties"] == 1
    assert ov["kpis"]["returns_closing_soon"] == 1
    assert ov["kpis"]["trials_charging_72h"] == 1
    assert ov["kpis"]["upcoming_subscription_30d_paise"] == 49900
    assert ov["protection_score"]["total_score"] > 0
    assert len(ov["protection_score"]["breakdown"]) == 5
    assert ov["weekly_report"]["due_7d_count"] >= 2
    assert any(a["kind"] == "return" for a in ov["alerts"])
    assert any(a["kind"] == "trial" for a in ov["alerts"])
