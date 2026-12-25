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


def test_preferences_password_change_export_and_clear_data(client: TestClient) -> None:
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Meera", "email": "meera@example.com", "password": "OldPassword123!"},
    )
    assert reg.status_code == 201
    refresh_token = reg.json()["refresh_token"]
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    bob = register_and_headers(client, "bob2@example.com", "Bob Two")

    # Update profile preferences including default currency and in-app toggle
    upd = client.patch(
        "/api/v1/auth/me",
        headers=headers,
        json={
            "name": "Meera Kapoor",
            "default_currency": "usd",
            "in_app_notifications_enabled": False,
            "email_notifications_enabled": False,
            "reminder_days_json": [7, 1, 0],
        },
    )
    assert upd.status_code == 200
    assert upd.json()["default_currency"] == "USD"
    assert upd.json()["in_app_notifications_enabled"] is False
    assert upd.json()["reminder_days_json"] == [7, 1, 0]

    bad_curr = client.patch("/api/v1/auth/me", headers=headers, json={"default_currency": "XYZ"})
    assert bad_curr.status_code == 422

    # Password validation & update revokes previous refresh tokens
    wrong_pw = client.post(
        "/api/v1/auth/change-password",
        headers=headers,
        json={"current_password": "WrongPassword!", "new_password": "NewPassword456!"},
    )
    assert wrong_pw.status_code == 400

    same_pw = client.post(
        "/api/v1/auth/change-password",
        headers=headers,
        json={"current_password": "OldPassword123!", "new_password": "OldPassword123!"},
    )
    assert same_pw.status_code == 400

    changed = client.post(
        "/api/v1/auth/change-password",
        headers=headers,
        json={"current_password": "OldPassword123!", "new_password": "NewPassword456!"},
    )
    assert changed.status_code == 204
    assert (
        client.post(
            "/api/v1/auth/refresh", json={"refresh_token": refresh_token}
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "meera@example.com", "password": "OldPassword123!"},
        ).status_code
        == 401
    )
    relogin = client.post(
        "/api/v1/auth/login",
        json={"email": "meera@example.com", "password": "NewPassword456!"},
    )
    assert relogin.status_code == 200
    headers = {"Authorization": f"Bearer {relogin.json()['access_token']}"}

    # Seed purchase (with formula-like merchant name) and subscription for Meera + Bob
    client.post(
        "/api/v1/items",
        headers=headers,
        json={
            "name": "Monitor",
            "merchant": "=SUM(1,2)",
            "purchase_date": "2026-06-01",
            "price_paise": 2500000,
            "currency": "USD",
        },
    )
    bob_item = client.post(
        "/api/v1/items",
        headers=bob,
        json={"name": "Bob Private Item", "purchase_date": "2026-06-01", "price_paise": 500000},
    )
    assert bob_item.status_code == 201

    exp_json = client.get("/api/v1/auth/me/export?format=json", headers=headers)
    assert exp_json.status_code == 200
    data = exp_json.json()
    assert "password_hash" not in data["account"]
    assert len(data["purchases"]) == 1
    assert data["purchases"][0]["name"] == "Monitor"
    assert "Bob Private Item" not in exp_json.text

    exp_csv = client.get("/api/v1/auth/me/export?format=csv", headers=headers)
    assert exp_csv.status_code == 200
    assert "text/csv" in exp_csv.headers["content-type"]
    assert "'=SUM(1,2)" in exp_csv.text
    assert "Bob Private Item" not in exp_csv.text

    # Clear data wipes Meera's records, keeps her account & Bob's data intact
    cleared = client.post("/api/v1/auth/me/clear-data", headers=headers)
    assert cleared.status_code == 204
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200
    assert client.get("/api/v1/items", headers=headers).json()["total"] == 0
    assert client.get("/api/v1/items", headers=bob).json()["total"] == 1
