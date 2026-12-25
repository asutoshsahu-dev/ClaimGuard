import calendar
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.schemas import UrgencyLevel


def get_zone(tz_name: str) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name)
    except Exception:
        return ZoneInfo("Asia/Kolkata")


def local_today(tz_name: str = "Asia/Kolkata", now: datetime | None = None) -> date:
    ref = now or datetime.now(UTC)
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=UTC)
    return ref.astimezone(get_zone(tz_name)).date()


def add_calendar_months(start_date: date, months: int) -> date:
    """Adds calendar months and clamps end-of-month dates (e.g. Jan 31 + 1m -> Feb 28/29)."""
    if months < 0:
        raise ValueError("months must be non-negative")
    total_months = (start_date.month - 1) + months
    year = start_date.year + total_months // 12
    month = (total_months % 12) + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(start_date.day, last_day))


def calculate_return_deadline(base_date: date, duration_days: int) -> date:
    if duration_days < 0:
        raise ValueError("duration_days must be non-negative")
    return base_date + timedelta(days=duration_days)


def days_remaining(deadline: date, today: date) -> int:
    return (deadline - today).days


def hours_remaining(deadline_at: datetime, now: datetime | None = None) -> float:
    ref = now or datetime.now(UTC)
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=UTC)
    target = deadline_at if deadline_at.tzinfo is not None else deadline_at.replace(tzinfo=UTC)
    return (target - ref).total_seconds() / 3600.0


def classify_urgency_date(deadline: date, today: date) -> UrgencyLevel:
    diff = days_remaining(deadline, today)
    if diff < 0:
        return "EXPIRED"
    if diff < 2:
        return "CRITICAL"
    if diff < 15:
        return "SOON"
    return "SAFE"


def classify_urgency_datetime(deadline_at: datetime, now: datetime | None = None) -> UrgencyLevel:
    hrs = hours_remaining(deadline_at, now)
    if hrs < 0:
        return "EXPIRED"
    if hrs < 48:
        return "CRITICAL"
    if hrs < 15 * 24:
        return "SOON"
    return "SAFE"


def deadline_sort_key(deadline_date: date | None, deadline_at: datetime | None, tz_name: str) -> datetime:
    if deadline_at is not None:
        return deadline_at if deadline_at.tzinfo else deadline_at.replace(tzinfo=UTC)
    assert deadline_date is not None
    local_end = datetime(
        deadline_date.year,
        deadline_date.month,
        deadline_date.day,
        23,
        59,
        59,
        tzinfo=get_zone(tz_name),
    )
    return local_end.astimezone(UTC)


def format_inr(paise: int | None, currency: str = "INR") -> str:
    if paise is None:
        return "Not recorded"
    rupees = paise / 100
    if currency.upper() != "INR":
        return f"{currency.upper()} {rupees:,.2f}"
    # Indian numbering system grouping (e.g. 1,24,990.00 or 1,24,990)
    sign = "-" if paise < 0 else ""
    abs_paise = abs(paise)
    whole, frac = divmod(abs_paise, 100)
    digits = str(whole)
    if len(digits) > 3:
        last3 = digits[-3:]
        rest = digits[:-3]
        groups = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        formatted_whole = ",".join(groups) + "," + last3
    else:
        formatted_whole = digits
    if frac == 0:
        return f"{sign}₹{formatted_whole}"
    return f"{sign}₹{formatted_whole}.{frac:02d}"
