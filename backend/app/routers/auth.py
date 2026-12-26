import csv
import hashlib
import io
import json
import logging
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.errors import AppError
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
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    UpdateProfileRequest,
    UserOut,
)
from app.services.auth_service import (
    authenticate_user,
    create_access_token,
    create_refresh_token,
    hash_password,
    rate_limiter,
    register_user,
    rotate_refresh_token,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])
logger = logging.getLogger("claimguard.auth")


def _client_key(request: Request, suffix: str) -> str:
    ip = request.client.host if request.client else "unknown"
    return f"{suffix}:{ip}"


def _issue_session(db: Session, user: User, settings: Settings) -> AuthResponse:
    access, expires_in = create_access_token(user, settings)
    refresh = create_refresh_token(db, user)
    return AuthResponse(
        access_token=access,
        refresh_token=refresh,
        expires_in=expires_in,
        user=UserOut.model_validate(user),
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "register"), limit=10, window_seconds=60)
    user = register_user(db, payload)
    return _issue_session(db, user, settings)


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "login"), limit=15, window_seconds=60)
    user = authenticate_user(db, payload.email, payload.password)
    return _issue_session(db, user, settings)


@router.post("/refresh", response_model=AuthResponse)
def refresh_session(
    payload: RefreshRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    user, access, expires_in, new_refresh = rotate_refresh_token(db, payload.refresh_token, settings)
    return AuthResponse(
        access_token=access,
        refresh_token=new_refresh,
        expires_in=expires_in,
        user=UserOut.model_validate(user),
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    payload: RefreshRequest | None = None,
    db: Session = Depends(get_db),
) -> Response:
    if payload is not None and payload.refresh_token:
        digest = hashlib.sha256(payload.refresh_token.encode("utf-8")).hexdigest()
        row = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == digest))
        if row is not None:
            row.revoked_at = utcnow()
            db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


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
    now = utcnow()
    for token_row in db.scalars(
        select(RefreshToken).where(
            RefreshToken.user_id == current_user.id, RefreshToken.revoked_at.is_(None)
        )
    ).all():
        token_row.revoked_at = now
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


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
                        _csv_cell(f"{item.name} — {cov.part_name}"),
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
    keys = list(
        db.scalars(select(Document.storage_key).where(Document.user_id == current_user.id)).all()
    )
    db.delete(current_user)
    db.commit()
    for key in keys:
        try:
            storage.delete(key)
        except Exception as exc:
            logger.warning("Failed to delete stored file key=%s: %s", key, type(exc).__name__)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
