import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.config import Settings
from app.integrations.email import get_email_provider
from app.models import Item, Notification, NotificationOutbox, Subscription, User
from app.schemas import JobRunResult
from app.services.date_service import days_remaining, format_inr, hours_remaining, local_today

_MAX_ATTEMPTS = 3


def _pick_day_window(prefix: str, diff_days: int, schedule: list[int]) -> str | None:
    if diff_days < 0:
        return None
    for threshold in sorted(schedule):
        if diff_days <= threshold:
            return f"{prefix}_{threshold}d"
    return None


def _claim_notification_and_outbox(
    db: Session,
    *,
    user: User,
    target_type: str,
    target_id: uuid.UUID,
    window_key: str,
    title: str,
    message: str,
    queue_email: bool,
    ref_now: datetime,
) -> tuple[bool, bool]:
    """
    Atomically claims (user_id, target_type, target_id, window_key) using database uniqueness.
    Only the caller that creates the notification inserts the outbox row in the same transaction.
    """
    created_notif = False
    notif_id: uuid.UUID | None = None

    if db.bind is not None and db.bind.dialect.name == "postgresql":
        stmt = (
            pg_insert(Notification)
            .values(
                id=uuid.uuid4(),
                user_id=user.id,
                target_type=target_type,
                target_id=target_id,
                window_key=window_key,
                title=title,
                message=message,
                is_read=False,
                created_at=ref_now,
            )
            .on_conflict_do_nothing(constraint="uq_notifications_idemp")
            .returning(Notification.id)
        )
        inserted_id = db.execute(stmt).scalar_one_or_none()
        if inserted_id is not None:
            created_notif = True
            notif_id = inserted_id
    else:
        try:
            with db.begin_nested():
                notif = Notification(
                    user_id=user.id,
                    target_type=target_type,
                    target_id=target_id,
                    window_key=window_key,
                    title=title,
                    message=message,
                    created_at=ref_now,
                )
                db.add(notif)
                db.flush()
                created_notif = True
                notif_id = notif.id
        except IntegrityError:
            created_notif = False

    queued_outbox = False
    if created_notif and notif_id is not None and queue_email:
        db.add(
            NotificationOutbox(
                notification_id=notif_id,
                channel="email",
                status="pending",
                attempt_count=0,
                next_attempt_at=ref_now,
                created_at=ref_now,
            )
        )
        queued_outbox = True

    return created_notif, queued_outbox


def scan_and_queue_reminders(
    db: Session,
    *,
    now: datetime | None = None,
) -> tuple[int, int, int]:
    ref_now = now or datetime.now(UTC)
    scanned = 0
    created = 0
    queued = 0

    users = db.scalars(select(User)).all()
    for user in users:
        if not user.in_app_notifications_enabled:
            continue
        today = local_today(user.timezone, ref_now)
        items = db.scalars(
            select(Item)
            .options(selectinload(Item.coverages))
            .where(Item.user_id == user.id, Item.archived_at.is_(None))
        ).all()

        days_schedule = sorted(
            {int(d) for d in (user.reminder_days_json or [30, 7, 3, 1, 0]) if 0 <= int(d) <= 90}
        )

        for item in items:
            if item.return_deadline_date and item.return_status not in {"returned", "refunded"}:
                scanned += 1
                diff = days_remaining(item.return_deadline_date, today)
                window_key = _pick_day_window("return", diff, days_schedule)
                if window_key:
                    policy = item.return_policy_type or "return"
                    title = f"{policy.capitalize()} deadline in {diff} day{'s' if diff != 1 else ''}: {item.name}"
                    msg = f"Your recorded {policy} window closes on {item.return_deadline_date.isoformat()}."
                    c, q = _claim_notification_and_outbox(
                        db,
                        user=user,
                        target_type="return",
                        target_id=item.id,
                        window_key=window_key,
                        title=title[:200],
                        message=msg,
                        queue_email=user.email_notifications_enabled,
                        ref_now=ref_now,
                    )
                    created += int(c)
                    queued += int(q)

            for cov in item.coverages:
                if cov.status in {"void", "claimed"}:
                    continue
                scanned += 1
                diff = days_remaining(cov.expires_on, today)
                window_key = _pick_day_window("warranty", diff, days_schedule)
                if window_key:
                    title = f"Warranty ending in {diff} day{'s' if diff != 1 else ''}: {item.name} ({cov.part_name})"
                    msg = f"Coverage for {cov.part_name} expires on {cov.expires_on.isoformat()}."
                    c, q = _claim_notification_and_outbox(
                        db,
                        user=user,
                        target_type="warranty",
                        target_id=cov.id,
                        window_key=window_key,
                        title=title[:200],
                        message=msg,
                        queue_email=user.email_notifications_enabled,
                        ref_now=ref_now,
                    )
                    created += int(c)
                    queued += int(q)

        subs = db.scalars(
            select(Subscription).where(
                Subscription.user_id == user.id,
                Subscription.status.in_(("trial_active", "paid_active")),
            )
        ).all()
        for sub in subs:
            scanned += 1
            hrs = hours_remaining(sub.next_charge_at, ref_now)
            window_key = None
            if 0 <= hrs <= 24:
                window_key = f"sub_24h_{sub.next_charge_at.date().isoformat()}"
            elif sub.status == "trial_active" and 24 < hrs <= 72:
                window_key = f"trial_72h_{sub.next_charge_at.date().isoformat()}"
            if window_key:
                amt = format_inr(sub.renewal_amount_paise, sub.currency)
                rounded_hrs = max(1, int(round(hrs)))
                title = f"Upcoming charge in ~{rounded_hrs}h: {sub.service_name} ({amt})"
                msg = (
                    f"Estimated renewal via {sub.payment_method} on "
                    f"{sub.next_charge_at.date().isoformat()}. ClaimGuard cannot cancel on your behalf."
                )
                c, q = _claim_notification_and_outbox(
                    db,
                    user=user,
                    target_type="subscription",
                    target_id=sub.id,
                    window_key=window_key,
                    title=title[:200],
                    message=msg,
                    queue_email=user.email_notifications_enabled,
                    ref_now=ref_now,
                )
                created += int(c)
                queued += int(q)

    db.commit()
    return scanned, created, queued


def dispatch_pending_outbox(
    db: Session,
    settings: Settings,
    *,
    now: datetime | None = None,
    batch_size: int = 50,
) -> tuple[int, int]:
    provider = get_email_provider(settings)
    if not provider.enabled:
        return 0, 0

    ref_now = now or datetime.now(UTC)
    stmt = (
        select(NotificationOutbox)
        .options(selectinload(NotificationOutbox.notification).selectinload(Notification.user))
        .where(
            NotificationOutbox.channel == "email",
            NotificationOutbox.status.in_(("pending", "failed")),
            NotificationOutbox.attempt_count < _MAX_ATTEMPTS,
            (NotificationOutbox.next_attempt_at.is_(None)) | (NotificationOutbox.next_attempt_at <= ref_now),
        )
        .order_by(NotificationOutbox.created_at)
        .limit(batch_size)
    )
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)

    rows = db.scalars(stmt).all()
    sent = 0
    failures = 0

    for row in rows:
        user = row.notification.user
        if not user.email_notifications_enabled:
            row.status = "sent"
            row.last_error = "Skipped: email notifications disabled by user."
            row.sent_at = ref_now
            continue

        row.status = "processing"
        row.attempt_count += 1
        db.flush()

        try:
            body = (
                f"{row.notification.message}\n\n"
                "Open ClaimGuard to review your purchase details and deadlines.\n"
                "Manage notification preferences in Settings."
            )
            provider.send(user.email, f"ClaimGuard: {row.notification.title}", body)
            row.status = "sent"
            row.sent_at = ref_now
            row.last_error = None
            sent += 1
        except Exception as exc:
            row.last_error = str(exc)[:400]
            if row.attempt_count >= _MAX_ATTEMPTS:
                row.status = "dead_letter"
                row.next_attempt_at = None
            else:
                row.status = "failed"
                backoff_minutes = 15 * (2 ** max(0, row.attempt_count - 1))
                row.next_attempt_at = ref_now + timedelta(minutes=backoff_minutes)
            failures += 1

    db.commit()
    return sent, failures


def run_reminder_job(db: Session, settings: Settings, *, now: datetime | None = None) -> JobRunResult:
    scanned, created, queued = scan_and_queue_reminders(db, now=now)
    sent, failures = dispatch_pending_outbox(db, settings, now=now)
    return JobRunResult(
        scanned_deadlines=scanned,
        notifications_created=created,
        outbox_events_queued=queued,
        emails_sent=sent,
        dispatch_failures=failures,
        email_provider_configured=settings.email_enabled,
    )
