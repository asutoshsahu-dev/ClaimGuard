import csv
import hashlib
import io
import json
import logging
from datetime import UTC, datetime
from urllib.parse import urlparse

from fastapi import APIRouter, Cookie, Depends, Query, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.errors import AppError
from app.integrations.email import get_email_provider
from app.integrations.storage import get_storage_backend
from app.models import (
    AIConversation,
    AuditLog,
    Document,
    IdempotencyKey,
    Item,
    Notification,
    RefreshToken,
    Subscription,
    User,
    WarrantyClaim,
    utcnow,
)
from app.schemas import (
    AuthResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    MessageOut,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    TwoFactorCodeRequest,
    TwoFactorEnableOut,
    TwoFactorLoginVerifyRequest,
    TwoFactorSetupOut,
    UpdateProfileRequest,
    UserOut,
    VerifyEmailRequest,
)
from app.services.auth_service import (
    authenticate_user,
    consume_email_verification_token,
    consume_password_reset_token,
    create_access_token,
    create_email_verification_token,
    create_mfa_challenge_token,
    create_password_reset_token,
    create_refresh_token,
    decode_mfa_challenge_token,
    hash_password,
    rate_limiter,
    register_user,
    revoke_all_refresh_tokens,
    rotate_refresh_token,
    verify_password,
)
from app.services.cache import cache
from app.services.security_tokens import (
    build_otpauth_uri,
    consume_recovery_code,
    decrypt_secret,
    encrypt_secret,
    generate_recovery_codes,
    generate_totp_secret,
    verify_totp,
)

router = APIRouter(prefix="/auth", tags=["auth"])
logger = logging.getLogger("claimguard.auth")

REFRESH_COOKIE_NAME = "cg_refresh_token"
REFRESH_COOKIE_MAX_AGE = 14 * 24 * 3600


def _client_key(request: Request, suffix: str) -> str:
    ip = request.client.host if request.client else "unknown"
    return f"{suffix}:{ip}"


def _check_honeypot(website: str | None) -> None:
    if website and website.strip():
        raise AppError("SPAM_DETECTED", "Request could not be processed.", status.HTTP_400_BAD_REQUEST)


def _set_refresh_cookie(response: Response, refresh_token: str, settings: Settings) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=settings.effective_cookie_secure,
        samesite="lax",
        max_age=REFRESH_COOKIE_MAX_AGE,
        path="/api/v1/auth",
    )


def _clear_refresh_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        httponly=True,
        secure=settings.effective_cookie_secure,
        samesite="lax",
        path="/api/v1/auth",
    )


def _verify_cookie_csrf(request: Request, settings: Settings) -> None:
    """When authenticating via cookie (no JSON body token), enforce same-origin or custom header."""
    origin = request.headers.get("Origin")
    if origin:
        parsed = urlparse(origin)
        origin_base = f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
        allowed = {o.rstrip("/") for o in settings.cors_origins}
        if settings.public_app_url:
            allowed.add(settings.public_app_url.rstrip("/"))
        if origin_base not in allowed:
            raise AppError("CSRF_REJECTED", "Cross-origin request rejected.", status.HTTP_403_FORBIDDEN)


def _issue_session(db: Session, user: User, settings: Settings, response: Response) -> AuthResponse:
    access, expires_in = create_access_token(user, settings)
    refresh = create_refresh_token(db, user)
    _set_refresh_cookie(response, refresh, settings)
    return AuthResponse(
        access_token=access,
        refresh_token=refresh,
        expires_in=expires_in,
        user=UserOut.model_validate(user),
    )


def _try_send_email(settings: Settings, to_email: str, subject: str, body: str) -> bool:
    provider = get_email_provider(settings)
    if not provider.enabled:
        return False
    try:
        provider.send(to_email, subject, body)
        return True
    except Exception as exc:
        logger.warning("Failed sending auth email: %s", type(exc).__name__)
        return False


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    _check_honeypot(payload.website)
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "register"), limit=10, window_seconds=60)
    user = register_user(db, payload)
    raw_verify = create_email_verification_token(
        db, user, ttl_hours=settings.email_verification_ttl_hours
    )
    verify_url = f"{settings.public_app_url.rstrip('/')}/verify-email?token={raw_verify}"
    _try_send_email(
        settings,
        user.email,
        "ClaimGuard: Verify your email address",
        f"Welcome to ClaimGuard.\n\nConfirm your email using this single-use link:\n{verify_url}\n\n"
        f"This link expires in {settings.email_verification_ttl_hours} hours.",
    )
    return _issue_session(db, user, settings, response)


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    _check_honeypot(payload.website)
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "login"), limit=15, window_seconds=60)
    user = authenticate_user(db, payload.email, payload.password)
    if user.totp_enabled and user.totp_secret_encrypted:
        mfa_token = create_mfa_challenge_token(user, settings)
        return AuthResponse(
            access_token="",
            refresh_token=None,
            expires_in=300,
            user=None,
            mfa_required=True,
            mfa_token=mfa_token,
        )
    return _issue_session(db, user, settings, response)


@router.post("/2fa/verify-login", response_model=AuthResponse)
def verify_two_factor_login(
    payload: TwoFactorLoginVerifyRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "mfa_verify"), limit=10, window_seconds=60)
    user_id_str = decode_mfa_challenge_token(payload.mfa_token, settings)
    from uuid import UUID

    user = db.get(User, UUID(user_id_str))
    if user is None or not user.totp_enabled or not user.totp_secret_encrypted:
        raise AppError("INVALID_MFA_CODE", "Two-factor verification unavailable.", status.HTTP_401_UNAUTHORIZED)
    secret = decrypt_secret(user.totp_secret_encrypted, settings.jwt_secret_key)
    if verify_totp(secret, payload.code):
        return _issue_session(db, user, settings, response)
    matched, remaining = consume_recovery_code(payload.code, list(user.recovery_codes_json or []))
    if matched:
        user.recovery_codes_json = remaining
        db.commit()
        return _issue_session(db, user, settings, response)
    raise AppError("INVALID_MFA_CODE", "Invalid authenticator or recovery code.", status.HTTP_401_UNAUTHORIZED)


@router.post("/refresh", response_model=AuthResponse)
def refresh_session(
    request: Request,
    response: Response,
    payload: RefreshRequest | None = None,
    cookie_token: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    raw_token = payload.refresh_token if payload and payload.refresh_token else None
    if not raw_token:
        _verify_cookie_csrf(request, settings)
        raw_token = cookie_token
    if not raw_token:
        raise AppError(
            "INVALID_REFRESH_TOKEN",
            "Refresh token is missing. Please sign in again.",
            status.HTTP_401_UNAUTHORIZED,
        )
    user, access, expires_in, new_refresh = rotate_refresh_token(db, raw_token, settings)
    _set_refresh_cookie(response, new_refresh, settings)
    return AuthResponse(
        access_token=access,
        refresh_token=new_refresh,
        expires_in=expires_in,
        user=UserOut.model_validate(user),
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    payload: RefreshRequest | None = None,
    cookie_token: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    raw_token = payload.refresh_token if payload and payload.refresh_token else cookie_token
    if cookie_token and not (payload and payload.refresh_token):
        _verify_cookie_csrf(request, settings)
    if raw_token:
        digest = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        row = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == digest))
        if row is not None:
            row.revoked_at = utcnow()
            db.commit()
    resp = Response(status_code=status.HTTP_204_NO_CONTENT)
    _clear_refresh_cookie(resp, settings)
    return resp


@router.post("/forgot-password", response_model=MessageOut)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessageOut:
    _check_honeypot(payload.website)
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "forgot_pw"), limit=6, window_seconds=60)
    normalized = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized))
    if user is not None:
        raw_token = create_password_reset_token(
            db, user, ttl_minutes=settings.password_reset_ttl_minutes
        )
        reset_url = f"{settings.public_app_url.rstrip('/')}/reset-password?token={raw_token}"
        _try_send_email(
            settings,
            user.email,
            "ClaimGuard: Password reset request",
            f"Use this single-use link to reset your password:\n{reset_url}\n\n"
            f"This link expires in {settings.password_reset_ttl_minutes} minutes. "
            "If you did not request this, you can safely ignore this email.",
        )
    # Generic response prevents email enumeration.
    return MessageOut(
        message="If an account matches that email address, a single-use password reset link has been sent."
    )


@router.post("/reset-password", response_model=MessageOut)
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessageOut:
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "reset_pw"), limit=10, window_seconds=60)
    consume_password_reset_token(db, payload.token, payload.new_password)
    return MessageOut(message="Your password has been updated. Please sign in with your new password.")


@router.post("/verify-email", response_model=MessageOut)
def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessageOut:
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "verify_email"), limit=15, window_seconds=60)
    consume_email_verification_token(db, payload.token)
    return MessageOut(message="Email address verified.")


@router.post("/resend-verification", response_model=MessageOut)
def resend_verification(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessageOut:
    if settings.rate_limit_enabled:
        rate_limiter.check(f"resend_verify:{current_user.id}", limit=3, window_seconds=300)
    if current_user.email_verified:
        return MessageOut(message="Your email address is already verified.")
    raw_verify = create_email_verification_token(
        db, current_user, ttl_hours=settings.email_verification_ttl_hours
    )
    verify_url = f"{settings.public_app_url.rstrip('/')}/verify-email?token={raw_verify}"
    sent = _try_send_email(
        settings,
        current_user.email,
        "ClaimGuard: Verify your email address",
        f"Confirm your email using this single-use link:\n{verify_url}\n\n"
        f"This link expires in {settings.email_verification_ttl_hours} hours.",
    )
    if sent:
        return MessageOut(message="Verification email sent. Check your inbox.")
    return MessageOut(
        message="Verification link generated, but outbound email delivery is not configured on this server."
    )


@router.post("/2fa/setup", response_model=TwoFactorSetupOut)
def setup_two_factor(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TwoFactorSetupOut:
    secret = generate_totp_secret()
    current_user.totp_secret_encrypted = encrypt_secret(secret, settings.jwt_secret_key)
    current_user.totp_enabled = False
    db.commit()
    return TwoFactorSetupOut(
        secret=secret,
        otpauth_uri=build_otpauth_uri(secret, current_user.email, settings.mfa_issuer),
    )


@router.post("/2fa/enable", response_model=TwoFactorEnableOut)
def enable_two_factor(
    payload: TwoFactorCodeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TwoFactorEnableOut:
    if not current_user.totp_secret_encrypted:
        raise AppError("MFA_NOT_INITIALIZED", "Start two-factor setup first.", status.HTTP_400_BAD_REQUEST)
    secret = decrypt_secret(current_user.totp_secret_encrypted, settings.jwt_secret_key)
    if not verify_totp(secret, payload.code):
        raise AppError("INVALID_MFA_CODE", "Verification code did not match. Try again.", status.HTTP_400_BAD_REQUEST)
    raw_codes, hashes = generate_recovery_codes(8)
    current_user.totp_enabled = True
    current_user.recovery_codes_json = hashes
    db.commit()
    return TwoFactorEnableOut(enabled=True, recovery_codes=raw_codes)


@router.post("/2fa/disable", response_model=MessageOut)
def disable_two_factor(
    payload: TwoFactorCodeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessageOut:
    if not current_user.totp_enabled or not current_user.totp_secret_encrypted:
        return MessageOut(message="Two-factor authentication is already disabled.")
    secret = decrypt_secret(current_user.totp_secret_encrypted, settings.jwt_secret_key)
    valid = verify_totp(secret, payload.code)
    if not valid:
        valid, _ = consume_recovery_code(payload.code, list(current_user.recovery_codes_json or []))
    if not valid:
        raise AppError("INVALID_MFA_CODE", "Enter a valid authenticator or recovery code.", status.HTTP_400_BAD_REQUEST)
    current_user.totp_enabled = False
    current_user.totp_secret_encrypted = None
    current_user.recovery_codes_json = None
    db.commit()
    return MessageOut(message="Two-factor authentication disabled.")


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(current_user)


@router.patch("/me", response_model=UserOut)
def update_me(
    payload: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        if field == "name" and isinstance(value, str):
            value = value.strip()
        setattr(current_user, field, value)
    db.commit()
    db.refresh(current_user)
    cache.delete_prefix(f"dash:{current_user.id}:")
    return UserOut.model_validate(current_user)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "change_password"), limit=10, window_seconds=60)
    if not verify_password(payload.current_password, current_user.password_hash):
        raise AppError(
            "INVALID_PASSWORD",
            "Current password is incorrect.",
            status.HTTP_400_BAD_REQUEST,
        )
    if payload.new_password == payload.current_password:
        raise AppError(
            "PASSWORD_UNCHANGED",
            "Choose a new password different from your current password.",
            status.HTTP_400_BAD_REQUEST,
        )
    current_user.password_hash = hash_password(payload.new_password)
    revoke_all_refresh_tokens(db, current_user.id)
    db.commit()
    resp = Response(status_code=status.HTTP_204_NO_CONTENT)
    _clear_refresh_cookie(resp, settings)
    return resp


def _csv_cell(val: object) -> str:
    text = "" if val is None else str(val)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{text}"
    return text


def _paise_decimal(paise: int | None) -> str:
    return f"{paise / 100:.2f}" if paise is not None else ""


@router.get("/me/export")
def export_my_data(
    fmt: str = Query(default="json", alias="format", pattern="^(json|csv)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    items = db.scalars(
        select(Item)
        .options(selectinload(Item.coverages))
        .where(Item.user_id == current_user.id)
        .order_by(Item.created_at.desc())
    ).all()
    subs = db.scalars(
        select(Subscription)
        .where(Subscription.user_id == current_user.id)
        .order_by(Subscription.created_at.desc())
    ).all()
    docs = db.scalars(
        select(Document)
        .where(Document.user_id == current_user.id)
        .order_by(Document.uploaded_at.desc())
    ).all()
    notifs = db.scalars(
        select(Notification)
        .where(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc())
    ).all()
    claims = db.scalars(
        select(WarrantyClaim)
        .where(WarrantyClaim.user_id == current_user.id)
        .order_by(WarrantyClaim.created_at.desc())
    ).all()

    stamp = datetime.now(UTC).date().isoformat()

    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "record_type",
                "name",
                "brand_or_provider",
                "category_or_cycle",
                "date",
                "deadline_date",
                "amount",
                "currency",
                "status",
                "reference_id",
                "notes",
            ]
        )
        for item in items:
            writer.writerow(
                [
                    _csv_cell("purchase"),
                    _csv_cell(item.name),
                    _csv_cell(item.merchant or item.brand),
                    _csv_cell(item.category),
                    _csv_cell(item.purchase_date.isoformat()),
                    _csv_cell(item.return_deadline_date.isoformat() if item.return_deadline_date else ""),
                    _csv_cell(_paise_decimal(item.price_paise)),
                    _csv_cell(item.currency),
                    _csv_cell(item.return_status),
                    _csv_cell(item.invoice_number or item.order_id or item.serial_number),
                    _csv_cell(item.notes),
                ]
            )
            for cov in item.coverages:
                writer.writerow(
                    [
                        _csv_cell("warranty"),
                        _csv_cell(f"{item.name}: {cov.part_name}"),
                        _csv_cell(cov.provider),
                        _csv_cell(cov.coverage_type),
                        _csv_cell(cov.coverage_start_date.isoformat()),
                        _csv_cell(cov.expires_on.isoformat()),
                        "",
                        _csv_cell(item.currency),
                        _csv_cell(cov.status),
                        _csv_cell(cov.claim_contact),
                        _csv_cell(cov.exclusions),
                    ]
                )
        for sub in subs:
            writer.writerow(
                [
                    _csv_cell("subscription"),
                    _csv_cell(sub.service_name),
                    _csv_cell(sub.provider or sub.payment_method),
                    _csv_cell(sub.billing_cycle),
                    _csv_cell(sub.start_date.isoformat() if sub.start_date else ""),
                    _csv_cell(sub.next_charge_at.date().isoformat()),
                    _csv_cell(_paise_decimal(sub.renewal_amount_paise)),
                    _csv_cell(sub.currency),
                    _csv_cell(sub.status),
                    _csv_cell(sub.cancel_url),
                    _csv_cell(sub.notes),
                ]
            )
        return Response(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="claimguard-export-{stamp}.csv"',
                "X-Content-Type-Options": "nosniff",
            },
        )

    payload = {
        "exported_at": datetime.now(UTC).isoformat(),
        "account": {
            "name": current_user.name,
            "email": current_user.email,
            "timezone": current_user.timezone,
            "default_currency": current_user.default_currency,
            "email_verified": current_user.email_verified,
            "totp_enabled": current_user.totp_enabled,
            "in_app_notifications_enabled": current_user.in_app_notifications_enabled,
            "email_notifications_enabled": current_user.email_notifications_enabled,
            "reminder_days_json": current_user.reminder_days_json,
        },
        "purchases": [
            {
                "id": str(item.id),
                "name": item.name,
                "brand": item.brand,
                "merchant": item.merchant,
                "category": item.category,
                "purchase_date": item.purchase_date.isoformat(),
                "price": _paise_decimal(item.price_paise),
                "currency": item.currency,
                "invoice_number": item.invoice_number,
                "order_id": item.order_id,
                "serial_number": item.serial_number,
                "return_deadline_date": item.return_deadline_date.isoformat()
                if item.return_deadline_date
                else None,
                "return_status": item.return_status,
                "notes": item.notes,
                "coverages": [
                    {
                        "id": str(cov.id),
                        "part_name": cov.part_name,
                        "provider": cov.provider,
                        "coverage_type": cov.coverage_type,
                        "coverage_start_date": cov.coverage_start_date.isoformat(),
                        "expires_on": cov.expires_on.isoformat(),
                        "status": cov.status,
                        "exclusions": cov.exclusions,
                    }
                    for cov in item.coverages
                ],
            }
            for item in items
        ],
        "subscriptions": [
            {
                "id": str(sub.id),
                "service_name": sub.service_name,
                "provider": sub.provider,
                "billing_cycle": sub.billing_cycle,
                "next_charge_at": sub.next_charge_at.isoformat(),
                "renewal_amount": _paise_decimal(sub.renewal_amount_paise),
                "currency": sub.currency,
                "status": sub.status,
                "notes": sub.notes,
            }
            for sub in subs
        ],
        "documents": [
            {
                "id": str(doc.id),
                "original_filename": doc.original_filename,
                "document_type": doc.document_type,
                "mime_type": doc.mime_type,
                "file_size_bytes": doc.file_size_bytes,
                "processing_status": doc.processing_status,
                "uploaded_at": doc.uploaded_at.isoformat(),
            }
            for doc in docs
        ],
        "notifications": [
            {
                "id": str(n.id),
                "title": n.title,
                "message": n.message,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat(),
            }
            for n in notifs
        ],
        "warranty_claims": [
            {
                "id": str(c.id),
                "subject": c.subject,
                "requested_resolution": c.requested_resolution,
                "status": c.status,
                "created_at": c.created_at.isoformat(),
            }
            for c in claims
        ],
    }
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="claimguard-export-{stamp}.json"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/me/clear-data", status_code=status.HTTP_204_NO_CONTENT)
def clear_my_data(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    storage = get_storage_backend(settings)
    keys = list(
        db.scalars(select(Document.storage_key).where(Document.user_id == current_user.id)).all()
    )
    uid = current_user.id
    db.execute(delete(WarrantyClaim).where(WarrantyClaim.user_id == uid))
    db.execute(delete(Document).where(Document.user_id == uid))
    db.execute(delete(Item).where(Item.user_id == uid))
    db.execute(delete(Subscription).where(Subscription.user_id == uid))
    db.execute(delete(Notification).where(Notification.user_id == uid))
    db.execute(delete(AIConversation).where(AIConversation.user_id == uid))
    db.execute(delete(IdempotencyKey).where(IdempotencyKey.user_id == uid))
    db.execute(delete(AuditLog).where(AuditLog.user_id == uid))
    db.commit()
    cache.delete_prefix(f"dash:{uid}:")
    for key in keys:
        try:
            storage.delete(key)
        except Exception as exc:
            logger.warning("Failed to delete stored file key=%s: %s", key, type(exc).__name__)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    storage = get_storage_backend(settings)
    uid = current_user.id
    keys = list(db.scalars(select(Document.storage_key).where(Document.user_id == uid)).all())
    db.delete(current_user)
    db.commit()
    cache.delete_prefix(f"dash:{uid}:")
    for key in keys:
        try:
            storage.delete(key)
        except Exception as exc:
            logger.warning("Failed to delete stored file key=%s: %s", key, type(exc).__name__)
    resp = Response(status_code=status.HTTP_204_NO_CONTENT)
    _clear_refresh_cookie(resp, settings)
    return resp
