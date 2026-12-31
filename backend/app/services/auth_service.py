import hashlib
import secrets
import threading
import time
from collections import deque
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.errors import AppError
from app.models import (
    EmailVerificationToken,
    PasswordResetToken,
    RefreshToken,
    User,
    utcnow,
)
from app.schemas import RegisterRequest
from app.services.cache import cache

_ph = PasswordHasher()


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def create_access_token(user: User, settings: Settings) -> tuple[str, int]:
    expires_seconds = settings.access_token_expire_minutes * 60
    now = datetime.now(UTC)
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role or "user",
        "typ": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=expires_seconds)).timestamp()),
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, expires_seconds


def create_mfa_challenge_token(user: User, settings: Settings) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user.id),
        "typ": "mfa_pending",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=5)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_mfa_challenge_token(token: str, settings: Settings) -> str:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "exp", "typ"]},
        )
        if payload.get("typ") != "mfa_pending":
            raise jwt.InvalidTokenError("Unexpected token type")
        return str(payload["sub"])
    except jwt.PyJWTError as exc:
        raise AppError(
            "INVALID_MFA_TOKEN",
            "Two-factor verification session expired. Please sign in again.",
            status.HTTP_401_UNAUTHORIZED,
        ) from exc


def create_refresh_token(db: Session, user: User, days: int = 14) -> str:
    raw = secrets.token_urlsafe(48)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=digest,
            expires_at=utcnow() + timedelta(days=days),
        )
    )
    db.commit()
    return raw


def revoke_all_refresh_tokens(db: Session, user_id) -> None:
    now = utcnow()
    for row in db.scalars(
        select(RefreshToken).where(
            RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None)
        )
    ).all():
        row.revoked_at = now


def rotate_refresh_token(db: Session, raw_token: str, settings: Settings) -> tuple[User, str, int, str]:
    digest = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    row = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == digest))
    now = utcnow()
    if row is None or row.revoked_at is not None or row.expires_at <= now:
        raise AppError(
            "INVALID_REFRESH_TOKEN",
            "Refresh token is invalid or expired. Please sign in again.",
            status.HTTP_401_UNAUTHORIZED,
        )
    user = db.get(User, row.user_id)
    if user is None:
        raise AppError("UNAUTHORIZED", "Account not found.", status.HTTP_401_UNAUTHORIZED)
    row.revoked_at = now
    new_raw = secrets.token_urlsafe(48)
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hashlib.sha256(new_raw.encode("utf-8")).hexdigest(),
            expires_at=now + timedelta(days=14),
        )
    )
    db.commit()
    access, expires_in = create_access_token(user, settings)
    return user, access, expires_in, new_raw


def decode_access_token(token: str, settings: Settings) -> str:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "exp"]},
        )
        if payload.get("typ") == "mfa_pending":
            raise jwt.InvalidTokenError("MFA challenge token cannot access protected routes")
        return str(payload["sub"])
    except jwt.PyJWTError as exc:
        raise AppError(
            "UNAUTHORIZED",
            "Your session has expired or is invalid. Please sign in again.",
            status.HTTP_401_UNAUTHORIZED,
        ) from exc


def create_password_reset_token(db: Session, user: User, ttl_minutes: int = 30) -> str:
    raw = secrets.token_urlsafe(48)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    now = utcnow()
    for old in db.scalars(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None)
        )
    ).all():
        old.used_at = now
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=digest,
            expires_at=now + timedelta(minutes=ttl_minutes),
        )
    )
    db.commit()
    return raw


def consume_password_reset_token(db: Session, raw_token: str, new_password: str) -> User:
    digest = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    row = db.scalar(select(PasswordResetToken).where(PasswordResetToken.token_hash == digest))
    now = utcnow()
    if row is None or row.used_at is not None or row.expires_at <= now:
        raise AppError(
            "INVALID_RESET_TOKEN",
            "Password reset link is invalid or has expired.",
            status.HTTP_400_BAD_REQUEST,
        )
    user = db.get(User, row.user_id)
    if user is None:
        raise AppError("INVALID_RESET_TOKEN", "Account not found.", status.HTTP_400_BAD_REQUEST)
    row.used_at = now
    user.password_hash = hash_password(new_password)
    revoke_all_refresh_tokens(db, user.id)
    db.commit()
    db.refresh(user)
    return user


def create_email_verification_token(db: Session, user: User, ttl_hours: int = 24) -> str:
    raw = secrets.token_urlsafe(48)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    now = utcnow()
    for old in db.scalars(
        select(EmailVerificationToken).where(
            EmailVerificationToken.user_id == user.id, EmailVerificationToken.used_at.is_(None)
        )
    ).all():
        old.used_at = now
    db.add(
        EmailVerificationToken(
            user_id=user.id,
            token_hash=digest,
            expires_at=now + timedelta(hours=ttl_hours),
        )
    )
    db.commit()
    return raw


def consume_email_verification_token(db: Session, raw_token: str) -> User:
    digest = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    row = db.scalar(
        select(EmailVerificationToken).where(EmailVerificationToken.token_hash == digest)
    )
    now = utcnow()
    if row is None or row.used_at is not None or row.expires_at <= now:
        raise AppError(
            "INVALID_VERIFICATION_TOKEN",
            "Verification link is invalid or has expired.",
            status.HTTP_400_BAD_REQUEST,
        )
    user = db.get(User, row.user_id)
    if user is None:
        raise AppError(
            "INVALID_VERIFICATION_TOKEN", "Account not found.", status.HTTP_400_BAD_REQUEST
        )
    row.used_at = now
    user.email_verified = True
    user.email_verified_at = now
    db.commit()
    db.refresh(user)
    return user


def register_user(db: Session, payload: RegisterRequest) -> User:
    normalized_email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise AppError(
            "EMAIL_EXISTS",
            "An account with that email already exists.",
            status.HTTP_409_CONFLICT,
        )
    user = User(
        name=payload.name.strip(),
        email=normalized_email,
        password_hash=hash_password(payload.password),
        timezone=payload.timezone,
        role="user",
        email_verified=False,
        is_demo=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate_user(db: Session, email: str, password: str) -> User:
    normalized_email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not verify_password(password, user.password_hash):
        raise AppError(
            "INVALID_CREDENTIALS",
            "Incorrect email or password.",
            status.HTTP_401_UNAUTHORIZED,
        )
    return user


class SimpleRateLimiter:
    """Sliding-window limiter backed by Redis when configured, with in-memory fallback."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, tuple[deque[float], int]] = {}
        self._last_sweep = time.monotonic()

    def _sweep(self, now: float) -> None:
        stale = [key for key, (q, win) in self._hits.items() if not q or q[-1] <= now - win]
        for key in stale:
            self._hits.pop(key, None)
        self._last_sweep = now

    def check(self, bucket: str, limit: int, window_seconds: int = 60) -> None:
        redis_count = cache.increment_window(bucket, window_seconds)
        if redis_count is not None:
            if redis_count > limit:
                raise AppError(
                    "RATE_LIMITED",
                    "Too many requests. Please wait a moment and try again.",
                    status.HTTP_429_TOO_MANY_REQUESTS,
                )
            return

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if len(self._hits) > 256 or now - self._last_sweep >= 60:
                self._sweep(now)
            entry = self._hits.get(bucket)
            if entry is None:
                q: deque[float] = deque()
                self._hits[bucket] = (q, window_seconds)
            else:
                q, _ = entry
                self._hits[bucket] = (q, window_seconds)
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= limit:
                raise AppError(
                    "RATE_LIMITED",
                    "Too many requests. Please wait a moment and try again.",
                    status.HTTP_429_TOO_MANY_REQUESTS,
                )
            q.append(now)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
            self._last_sweep = time.monotonic()


rate_limiter = SimpleRateLimiter()
