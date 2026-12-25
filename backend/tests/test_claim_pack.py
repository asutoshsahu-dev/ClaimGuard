from fastapi.testclient import TestClient

from tests.conftest import register_and_headers


def test_claim_pack_uses_confirmed_data_and_placeholders(client: TestClient) -> None:
    headers = register_and_headers(client, "claim@example.com")
    item = client.post(
        "/api/v1/items",
        headers=headers,
        json={
            "name": "Wireless Earbuds",
            "brand": "SoundCo",
            "merchant": "MegaMart",
            "purchase_date": "2026-10-10",
            "price_paise": 799900,
            "invoice_number": "MM-2026-441",
            "coverages": [
                {
                    "part_name": "Charging case",
                    "coverage_start_date": "2026-10-10",
                    "duration_months": 12,
                    "source_type": "document",
                }
            ],
        },
    ).json()

    pack = client.get(f"/api/v1/items/{item['id']}/claim-pack", headers=headers).json()
    assert pack["product_name"] == "Wireless Earbuds"
    assert pack["invoice_number"] == "MM-2026-441"
    assert "[describe the defect]" in pack["email_draft"]
    assert "[serial number or IMEI]" in pack["email_draft"]
    assert "serial number / IMEI" in pack["missing_fields"]
    assert "Charging case" in pack["email_draft"]
    assert "does not determine claim eligibility" in pack["disclaimer"]
