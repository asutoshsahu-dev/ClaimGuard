from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_session_factory
from app.models import Item, Notification, NotificationOutbox, Subscription, User
from app.services.auth_service import hash_password
from app.services.date_service import local_today
from app.services.reminder_service import dispatch_pending_outbox, run_reminder_job


def test_cron_secret_required(client: TestClient) -> None:
    assert client.post("/api/v1/jobs/run-reminders").status_code == 401
    assert (
        client.post("/api/v1/jobs/run-reminders", headers={"X-CRON-SECRET": "wrong"}).status_code
        == 401
    )
    ok = client.post(
        "/api/v1/jobs/run-reminders",
        headers={"X-CRON-SECRET": get_settings().cron_secret},
    )
    assert ok.status_code == 200


def test_reminder_idempotency_repeated_concurrent_and_retry(
    db_session: Session, monkeypatch
) -> None:
    settings = get_settings().model_copy(
        update={"email_provider": "resend", "email_api_key": "re_test_key"}
    )
    now = datetime(2026, 12, 25, 3, 30, tzinfo=UTC)
    today = local_today("Asia/Kolkata", now)

    user = User(
        name="Remind User",
        email="remind@example.com",
        password_hash=hash_password("StrongPassword123!"),
        timezone="Asia/Kolkata",
        email_notifications_enabled=True,
    )
    db_session.add(user)
    db_session.flush()
    db_session.add(
        Item(
            user_id=user.id,
            name="Monitor",
            purchase_date=today - timedelta(days=5),
            return_deadline_date=today + timedelta(days=1),
            return_policy_type="return",
        )
    )
    db_session.add(
        Subscription(
            user_id=user.id,
            service_name="CancelledTrial",
            payment_method="UPI",
            billing_cycle="trial",
            next_charge_at=now + timedelta(hours=12),
            renewal_amount_paise=49900,
            status="cancelled",
        )
    )
    db_session.commit()

    # Simulate transient email failure on first pass
    sent_calls: list[str] = []

    class FlakyEmail:
        enabled = True

        def __init__(self, fail: bool) -> None:
            self.fail = fail

        def send(self, to_email: str, subject: str, body_text: str) -> None:
            if self.fail:
                raise RuntimeError("Provider temporarily unavailable")
            sent_calls.append(to_email)

    monkeypatch.setattr(
        "app.services.reminder_service.get_email_provider", lambda _s: FlakyEmail(fail=True)
    )
    r1 = run_reminder_job(db_session, settings, now=now)
    r2 = run_reminder_job(db_session, settings, now=now)
    r3 = run_reminder_job(db_session, settings, now=now)
    assert r1.notifications_created == 1
    assert r2.notifications_created == 0
    assert r3.notifications_created == 0
    assert r1.dispatch_failures == 1

    # Concurrent runs cannot duplicate notifications
    def _worker() -> int:
        with get_session_factory()() as s:
            return run_reminder_job(s, settings, now=now).notifications_created

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(lambda _: _worker(), range(3)))
    assert sum(results) == 0

    notif_count = db_session.scalar(select(func.count(Notification.id)))
    outbox_count = db_session.scalar(select(func.count(NotificationOutbox.id)))
    assert notif_count == 1
    assert outbox_count == 1

    # After backoff window, retry succeeds without duplicating notification
    monkeypatch.setattr(
        "app.services.reminder_service.get_email_provider", lambda _s: FlakyEmail(fail=False)
    )
    sent, failures = dispatch_pending_outbox(
        db_session, settings, now=now + timedelta(minutes=30)
    )
    assert sent == 1
    assert failures == 0
    assert len(sent_calls) == 1
    assert db_session.scalar(select(func.count(Notification.id))) == 1
