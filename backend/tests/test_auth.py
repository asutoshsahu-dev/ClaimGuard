from fastapi.testclient import TestClient

from tests.conftest import register_and_headers


def test_health_and_ready(client: TestClient) -> None:
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"
    assert h.json()["features"]["llm_enabled"] is False
    r = client.get("/ready")
    assert r.status_code == 200
    assert r.json()["status"] == "ready"


def test_auth_lifecycle_and_no_password_hash_leak(client: TestClient) -> None:
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Priya Nair", "email": "priya@example.com", "password": "StrongPassword123!"},
    )
    assert reg.status_code == 201
    body = reg.json()
    assert "password_hash" not in body["user"]
    assert body["user"]["email"] == "priya@example.com"

    dup = client.post(
        "/api/v1/auth/register",
        json={"name": "Priya Two", "email": "PRIYA@example.com", "password": "StrongPassword123!"},
    )
    assert dup.status_code == 409

    bad = client.post(
        "/api/v1/auth/login",
        json={"email": "priya@example.com", "password": "WrongPassword"},
    )
    assert bad.status_code == 401

    ok = client.post(
        "/api/v1/auth/login",
        json={"email": "priya@example.com", "password": "StrongPassword123!"},
    )
    assert ok.status_code == 200
    headers = {"Authorization": f"Bearer {ok.json()['access_token']}"}
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert "password_hash" not in me.json()

    # Delete account cleans up access
    deleted = client.delete("/api/v1/auth/me", headers=headers)
    assert deleted.status_code == 204
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_cross_user_isolation_returns_404(client: TestClient) -> None:
    alice = register_and_headers(client, "alice@example.com", "Alice")
    bob = register_and_headers(client, "bob@example.com", "Bob")

    created = client.post(
        "/api/v1/items",
        headers=alice,
        json={
            "name": "Alice Laptop",
            "purchase_date": "2026-06-01",
            "price_paise": 6500000,
            "coverages": [
                {"part_name": "Battery", "coverage_start_date": "2026-06-01", "duration_months": 12}
            ],
        },
    )
    assert created.status_code == 201
    item_id = created.json()["id"]
    cov_id = created.json()["coverages"][0]["id"]

    # Bob cannot read, update, delete, add coverage, or get claim pack for Alice's item
    assert client.get(f"/api/v1/items/{item_id}", headers=bob).status_code == 404
    assert client.patch(f"/api/v1/items/{item_id}", headers=bob, json={"name": "Hacked"}).status_code == 404
    assert client.delete(f"/api/v1/items/{item_id}", headers=bob).status_code == 404
    assert client.get(f"/api/v1/items/{item_id}/claim-pack", headers=bob).status_code == 404
    assert client.patch(f"/api/v1/coverages/{cov_id}", headers=bob, json={"status": "void"}).status_code == 404
    assert client.delete(f"/api/v1/coverages/{cov_id}", headers=bob).status_code == 404
