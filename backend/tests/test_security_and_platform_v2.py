import hashlib
import hmac
import io
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Item, NotificationOutbox, User, utcnow
from app.services.auth_service import create_email_verification_token, create_password_reset_token
from app.services.circuit_breaker import CircuitBreaker, CircuitOpenError
from app.services.date_service import local_today
from app.services.invoice_pipeline import sanitize_image_bytes
from app.services.reminder_service import dispatch_pending_outbox, scan_and_queue_reminders
from app.services.security_tokens import compute_totp
from tests.conftest import register_and_headers


def test_security_headers_and_metrics_auth(client: TestClient) -> None:
    res = client.get("/health")
    assert res.status_code == 200
    assert "default-src 'none'" in res.headers["content-security-policy"]
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["x-frame-options"] == "DENY"
    assert res.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert "camera=()" in res.headers["permissions-policy"]

    assert client.get("/metrics").status_code == 401
    ok = client.get("/metrics", headers={"X-CRON-SECRET": get_settings().cron_secret})
    assert ok.status_code == 200
    body = ok.json()
    assert body["total_requests"] >= 1
    assert "overall_p95_ms" in body


def test_honeypot_blocks_spam_requests(client: TestClient) -> None:
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "name": "Bot",
            "email": "bot@example.com",
            "password": "StrongPassword123!",
            "website": "https://spam.example",
        },
    )
    assert reg.status_code == 400
    assert reg.json()["error"]["code"] == "SPAM_DETECTED"

    fp = client.post(
        "/api/v1/auth/forgot-password",
        json={"email": "bot@example.com", "website": "spam"},
    )
    assert fp.status_code == 400


def test_httponly_cookie_and_csrf_protection(client: TestClient) -> None:
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Cookie User", "email": "cookie@example.com", "password": "StrongPassword123!"},
    )
    assert reg.status_code == 201
    set_cookie = reg.headers.get("set-cookie", "").lower()
    assert "cg_refresh_token=" in set_cookie
    assert "httponly" in set_cookie
    assert "samesite=lax" in set_cookie

    # Cross-origin cookie refresh rejected by CSRF check
    csrf_bad = client.post(
        "/api/v1/auth/refresh",
        headers={"Origin": "https://evil.example.com"},
        json={},
    )
    assert csrf_bad.status_code == 403

    # Same-origin cookie refresh rotates cleanly
    refreshed = client.post(
        "/api/v1/auth/refresh",
        headers={"Origin": "http://localhost:5173"},
        json={},
    )
    assert refreshed.status_code == 200
    assert refreshed.json()["access_token"]

    logout = client.post("/api/v1/auth/logout", headers={"Origin": "http://localhost:5173"})
    assert logout.status_code == 204


def test_password_reset_and_email_verification_single_use(
    client: TestClient, db_session: Session
) -> None:
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Verify User", "email": "verify@example.com", "password": "OldPassword123!"},
    )
    assert reg.status_code == 201
    old_refresh = reg.json()["refresh_token"]
    assert reg.json()["user"]["email_verified"] is False

    user = db_session.scalar(select(User).where(User.email == "verify@example.com"))
    assert user is not None

    # Email verification single-use
    verify_tok = create_email_verification_token(db_session, user)
    v1 = client.post("/api/v1/auth/verify-email", json={"token": verify_tok})
    assert v1.status_code == 200
    v2 = client.post("/api/v1/auth/verify-email", json={"token": verify_tok})
    assert v2.status_code == 400
    db_session.refresh(user)
    assert user.email_verified is True

    # Forgot password returns non-enumerating generic message
    fp = client.post("/api/v1/auth/forgot-password", json={"email": "nobody@example.com"})
    assert fp.status_code == 200

    # Password reset single-use and revokes old refresh token
    reset_tok = create_password_reset_token(db_session, user)
    r1 = client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_tok, "new_password": "BrandNewPassword123!"},
    )
    assert r1.status_code == 200
    r2 = client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_tok, "new_password": "AnotherPassword123!"},
    )
    assert r2.status_code == 400
    assert (
        client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh}).status_code == 401
    )
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "verify@example.com", "password": "BrandNewPassword123!"},
        ).status_code
        == 200
    )


def test_totp_2fa_lifecycle_and_recovery_codes(client: TestClient) -> None:
    headers = register_and_headers(client, "mfa@example.com", "MFA User")
    setup = client.post("/api/v1/auth/2fa/setup", headers=headers)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert setup.json()["otpauth_uri"].startswith("otpauth://totp/")

    bad = client.post("/api/v1/auth/2fa/enable", headers=headers, json={"code": "000000"})
    assert bad.status_code == 400

    code = compute_totp(secret)
    enabled = client.post("/api/v1/auth/2fa/enable", headers=headers, json={"code": code})
    assert enabled.status_code == 200
    recovery_codes = enabled.json()["recovery_codes"]
    assert len(recovery_codes) == 8

    # Login now returns mfa_required
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "mfa@example.com", "password": "StrongPassword123!"},
    )
    assert login.status_code == 200
    assert login.json()["mfa_required"] is True
    mfa_token = login.json()["mfa_token"]
    assert mfa_token

    # Recovery code works once
    v_rec = client.post(
        "/api/v1/auth/2fa/verify-login",
        json={"mfa_token": mfa_token, "code": recovery_codes[0]},
    )
    assert v_rec.status_code == 200
    assert v_rec.json()["access_token"]

    v_rec_reuse = client.post(
        "/api/v1/auth/2fa/verify-login",
        json={"mfa_token": mfa_token, "code": recovery_codes[0]},
    )
    assert v_rec_reuse.status_code == 401

    # Valid TOTP disables 2FA
    dis = client.post(
        "/api/v1/auth/2fa/disable",
        headers=headers,
        json={"code": compute_totp(secret)},
    )
    assert dis.status_code == 200


def test_rbac_admin_routes_and_dead_letter_queue(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    user_headers = register_and_headers(client, "member@example.com", "Member")
    assert client.get("/api/v1/admin/audit-summary", headers=user_headers).status_code == 403
    assert client.get("/api/v1/admin/outbox/dead-letters", headers=user_headers).status_code == 403

    admin_headers = register_and_headers(client, "admin@example.com", "Admin")
    admin_user = db_session.scalar(select(User).where(User.email == "admin@example.com"))
    assert admin_user is not None
    admin_user.role = "admin"
    db_session.commit()

    # Force an outbox record to exhaust 3 attempts -> dead_letter
    today = local_today("Asia/Kolkata", datetime(2026, 12, 25, 3, 30, tzinfo=UTC))
    db_session.add(
        Item(
            user_id=admin_user.id,
            name="Camera",
            purchase_date=today - timedelta(days=2),
            return_deadline_date=today + timedelta(days=1),
        )
    )
    db_session.commit()

    settings = get_settings().model_copy(
        update={"email_provider": "resend", "email_api_key": "re_test_key"}
    )

    class AlwaysFailEmail:
        enabled = True

        def send(self, to_email: str, subject: str, body_text: str) -> None:
            raise RuntimeError("Permanent failure")

    monkeypatch.setattr("app.services.reminder_service.get_email_provider", lambda _s: AlwaysFailEmail())
    t0 = datetime(2026, 12, 25, 3, 30, tzinfo=UTC)
    scan_and_queue_reminders(db_session, now=t0)
    dispatch_pending_outbox(db_session, settings, now=t0)
    dispatch_pending_outbox(db_session, settings, now=t0 + timedelta(minutes=30))
    dispatch_pending_outbox(db_session, settings, now=t0 + timedelta(minutes=90))

    dlq_row = db_session.scalar(select(NotificationOutbox))
    assert dlq_row is not None
    assert dlq_row.status == "dead_letter"

    summary = client.get("/api/v1/admin/audit-summary", headers=admin_headers)
    assert summary.status_code == 200
    assert summary.json()["dead_letter_outbox_count"] == 1

    dlqs = client.get("/api/v1/admin/outbox/dead-letters", headers=admin_headers)
    assert dlqs.status_code == 200
    assert len(dlqs.json()) == 1

    retry = client.post(f"/api/v1/admin/outbox/{dlq_row.id}/retry", headers=admin_headers)
    assert retry.status_code == 200
    assert retry.json()["status"] == "pending"


def test_image_sanitization_strips_exif_metadata() -> None:
    img = Image.new("RGB", (32, 32), color=(200, 120, 90))
    exif = Image.Exif()
    exif[0x010E] = "SensitiveCameraNote"
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    raw = buf.getvalue()
    assert b"SensitiveCameraNote" in raw

    cleaned = sanitize_image_bytes(raw, "image/jpeg")
    assert b"SensitiveCameraNote" not in cleaned
    with Image.open(io.BytesIO(cleaned)) as verified:
        assert verified.size == (32, 32)
        assert not verified.getexif()


def test_circuit_breaker_and_webhook_hmac_and_features(
    client: TestClient, monkeypatch
) -> None:
    cb = CircuitBreaker("test", failure_threshold=2, recovery_seconds=60.0)
    cb.record_failure()
    assert cb.state == "closed"
    cb.record_failure()
    assert cb.state == "open"
    try:
        cb.before_call()
        raise AssertionError("Expected CircuitOpenError")
    except CircuitOpenError:
        pass
    cb.record_success()
    assert cb.state == "closed"

    # Features endpoint
    feats = client.get("/api/v1/features")
    assert feats.status_code == 200
    assert "two_factor_auth" in feats.json()

    # Webhook signature verification
    assert client.post("/api/v1/webhooks/email", content=b'{"event":"bounce"}').status_code == 503
    monkeypatch.setenv("WEBHOOK_SECRET", "whsec_test_secret_value")
    get_settings.cache_clear()
    payload = b'{"event":"bounce","id":"123"}'
    assert (
        client.post(
            "/api/v1/webhooks/email",
            content=payload,
            headers={"X-Webhook-Signature": "sha256=deadbeef"},
        ).status_code
        == 401
    )
    sig = hmac.new(b"whsec_test_secret_value", payload, hashlib.sha256).hexdigest()
    ok = client.post(
        "/api/v1/webhooks/email",
        content=payload,
        headers={"X-Webhook-Signature": f"sha256={sig}"},
    )
    assert ok.status_code == 200
    assert ok.json()["status"] == "accepted"
    # Keep cache clean for later tests
    _ = utcnow()
