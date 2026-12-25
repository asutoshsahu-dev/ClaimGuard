from datetime import date

from fastapi.testclient import TestClient

from app.services.date_service import add_calendar_months, calculate_return_deadline, format_inr
from tests.conftest import register_and_headers


def test_calendar_month_arithmetic_month_end_and_leap_year() -> None:
    assert add_calendar_months(date(2025, 1, 31), 1) == date(2025, 2, 28)
    assert add_calendar_months(date(2024, 1, 31), 1) == date(2024, 2, 29)  # leap year
    assert add_calendar_months(date(2024, 2, 29), 12) == date(2025, 2, 28)
    assert add_calendar_months(date(2026, 3, 31), 1) == date(2026, 4, 30)
    assert add_calendar_months(date(2026, 12, 15), 2) == date(2027, 2, 15)
    assert calculate_return_deadline(date(2026, 10, 1), 10) == date(2026, 10, 11)
    assert format_inr(7_849_000) == "₹78,490"
    assert format_inr(12_345_678) == "₹1,23,456.78"


def test_multi_part_warranty_independent_expiry(client: TestClient) -> None:
    headers = register_and_headers(client, "warranty@example.com")
    item_resp = client.post(
        "/api/v1/items",
        headers=headers,
        json={
            "name": "ProBook",
            "purchase_date": "2024-01-31",
            "coverages": [
                {"part_name": "Chassis", "coverage_start_date": "2024-01-31", "duration_months": 24},
                {"part_name": "Battery", "coverage_start_date": "2024-01-31", "duration_months": 1},
            ],
        },
    )
    assert item_resp.status_code == 201
    covs = {c["part_name"]: c for c in item_resp.json()["coverages"]}
    assert covs["Battery"]["expires_on"] == "2024-02-29"
    assert covs["Chassis"]["expires_on"] == "2026-01-31"

    # Explicit expiry overrides duration calculation
    added = client.post(
        f"/api/v1/items/{item_resp.json()['id']}/coverages",
        headers=headers,
        json={
            "part_name": "Charger",
            "coverage_start_date": "2024-01-31",
            "expires_on": "2025-05-15",
            "source_type": "document",
        },
    )
    assert added.status_code == 201
    assert added.json()["expires_on"] == "2025-05-15"
