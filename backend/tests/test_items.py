from fastapi.testclient import TestClient

from tests.conftest import register_and_headers


def test_purchase_crud_paise_and_idempotency(client: TestClient) -> None:
    headers = register_and_headers(client, "buyer@example.com")
    payload = {
        "name": "Pixel 9a",
        "brand": "Google",
        "merchant": "Flipkart",
        "category": "Mobile",
        "purchase_date": "2026-10-01",
        "return_window_days": 7,
        "return_policy_type": "replacement",
        "price_paise": 4999900,
        "invoice_number": "FK-2026-771",
        "serial_number": "IMEI1234567890",
        "coverages": [
            {"part_name": "Device", "coverage_start_date": "2026-10-01", "duration_months": 12},
            {"part_name": "Adapter", "coverage_start_date": "2026-10-01", "duration_months": 6},
        ],
    }

    r1 = client.post("/api/v1/items", headers={**headers, "Idempotency-Key": "order-fk-771"}, json=payload)
    assert r1.status_code == 201
    item = r1.json()
    assert item["price_paise"] == 4999900
    assert item["return_deadline_date"] == "2026-10-08"
    assert len(item["coverages"]) == 2

    # Same idempotency key + same body returns same record without duplicate
    r2 = client.post("/api/v1/items", headers={**headers, "Idempotency-Key": "order-fk-771"}, json=payload)
    assert r2.status_code == 201
    assert r2.json()["id"] == item["id"]

    # Same key + different body fails loudly with 422
    bad_payload = {**payload, "name": "Different Phone"}
    r3 = client.post("/api/v1/items", headers={**headers, "Idempotency-Key": "order-fk-771"}, json=bad_payload)
    assert r3.status_code == 422

    # Search filters work
    listing = client.get("/api/v1/items?q=FK-2026-771", headers=headers)
    assert listing.status_code == 200
    assert listing.json()["total"] == 1

    # Archive removes from default listing
    patched = client.patch(f"/api/v1/items/{item['id']}", headers=headers, json={"archived": True})
    assert patched.status_code == 200
    assert patched.json()["archived_at"] is not None
    assert client.get("/api/v1/items", headers=headers).json()["total"] == 0
    assert client.get("/api/v1/items?include_archived=true", headers=headers).json()["total"] == 1
