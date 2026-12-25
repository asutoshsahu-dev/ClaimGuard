from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.models import Item, Subscription, User, WarrantyCoverage
from app.services.auth_service import hash_password
from app.services.date_service import local_today
from app.services.timeline_service import build_timeline_events


def test_timeline_sorting_and_urgency_thresholds(db_session: Session) -> None:
    user = User(
        name="Clock Tester",
        email="clock@example.com",
        password_hash=hash_password("StrongPassword123!"),
        timezone="Asia/Kolkata",
    )
    db_session.add(user)
    db_session.commit()

    now = datetime(2026, 12, 25, 6, 0, tzinfo=UTC)  # 11:30 IST
    today = local_today(user.timezone, now)

    item = Item(
        user_id=user.id,
        name="Mixer",
        purchase_date=today - timedelta(days=30),
        return_deadline_date=today - timedelta(days=2),  # EXPIRED
    )
    db_session.add(item)
    db_session.flush()

    db_session.add_all(
        [
            WarrantyCoverage(
                item_id=item.id,
                part_name="Motor",
                coverage_start_date=today - timedelta(days=30),
                expires_on=today + timedelta(days=40),  # SAFE
                source_type="user_entered",
            ),
            WarrantyCoverage(
                item_id=item.id,
                part_name="Jar",
                coverage_start_date=today - timedelta(days=30),
                expires_on=today + timedelta(days=7),  # SOON
                source_type="user_entered",
            ),
        ]
    )
    db_session.add(
        Subscription(
            user_id=user.id,
            service_name="MusicTrial",
            payment_method="UPI",
            billing_cycle="trial",
            next_charge_at=now + timedelta(hours=20),  # CRITICAL
            renewal_amount_paise=11900,
            status="trial_active",
        )
    )
    db_session.commit()

    events = build_timeline_events(db_session, user, now=now, include_expired=True)
    urgencies = [e.urgency for e in events]
    assert urgencies == ["EXPIRED", "CRITICAL", "SOON", "SAFE"]

    active_only = build_timeline_events(db_session, user, now=now, include_expired=False)
    assert [e.urgency for e in active_only] == ["CRITICAL", "SOON", "SAFE"]
