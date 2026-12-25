from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.errors import AppError
from app.integrations.storage import get_storage_backend
from app.models import Document, RefreshToken, User, utcnow
from app.schemas import (
    AuthResponse,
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
    get_demo_user,
    rate_limiter,
    register_user,
    rotate_refresh_token,
)

router = APIRouter(prefix="/auth", tags=["auth"])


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


@router.post("/demo", response_model=AuthResponse)
def demo_login(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    if settings.rate_limit_enabled:
        rate_limiter.check(_client_key(request, "demo"), limit=20, window_seconds=60)
    user = get_demo_user(db, settings)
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
        import hashlib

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


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    if current_user.is_demo:
        raise AppError(
            "DEMO_PROTECTED",
            "The shared demo account cannot be deleted.",
            status.HTTP_403_FORBIDDEN,
        )

    storage = get_storage_backend(settings)
    keys = db.scalars(select(Document.storage_key).where(Document.user_id == current_user.id)).all()
    db.delete(current_user)
    db.commit()
    for key in keys:
        try:
            storage.delete(key)
        except Exception:
            pass
    return Response(status_code=status.HTTP_204_NO_CONTENT)
