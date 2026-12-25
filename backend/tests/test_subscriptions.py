from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from tests.conftest import register_and_headers


def test_subscription_high_risk_and_cancel_excludes_from_timeline(client: TestClient) -> None:
    headers = register_and_headers(client, "subs@example.com")
    charge_at = (datetime.now(UTC) + timedelta(hours=30)).isoformat()

    created = client.post(
        "/api/v1/subscriptions",
        headers=headers,
        json={
            "service_name": "StreamPlus",
            "payment_method": "UPI Autopay",
            "billing_cycle": "trial",
            "next_charge_at": charge_at,
            "renewal_amount_paise": 69900,
            "cancel_url": "https://example.com/cancel",
            "status": "trial_active",
        },
    )
    assert created.status_code == 201
    sub = created.json()
    assert sub["high_risk_trial"] is True
    assert sub["urgency"] == "CRITICAL"

    summary = client.get("/api/v1/dashboard/summary", headers=headers).json()
    assert summary["trials_charging_soon"] == 1
    assert summary["trial_amount_at_risk_paise"] == 69900

    # Reject unsafe non-http(s) cancel URL
    bad = client.post(
        "/api/v1/subscriptions",
        headers=headers,
        json={
            "service_name": "BadUrl",
            "payment_method": "Card",
            "next_charge_at": charge_at,
            "renewal_amount_paise": 10000,
            "cancel_url": "javascript:alert(1)",
        },
    )
    assert bad.status_code == 422

    # Cancel excludes from upcoming timeline & risk total
    cancelled = client.post(f"/api/v1/subscriptions/{sub['id']}/cancel", headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"

    summary_after = client.get("/api/v1/dashboard/summary", headers=headers).json()
    assert summary_after["trials_charging_soon"] == 0
    assert summary_after["trial_amount_at_risk_paise"] == 0
    timeline = client.get("/api/v1/timeline", headers=headers).json()
    assert all(e["event_type"] != "subscription" for e in timeline)
