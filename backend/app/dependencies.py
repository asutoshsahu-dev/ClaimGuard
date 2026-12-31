import hmac
import uuid
from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Header, status
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db, set_rls_user_context
from app.errors import AppError
from app.models import User
from app.services.auth_service import decode_access_token


def get_current_user(
    authorization: Annotated[str | None, Header()] = None,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AppError("UNAUTHORIZED", "Authentication required.", status.HTTP_401_UNAUTHORIZED)
    token = authorization.split(" ", 1)[1].strip()
    user_id_str = decode_access_token(token, settings)
    try:
        user_id = uuid.UUID(user_id_str)
    except ValueError as exc:
        raise AppError(
            "UNAUTHORIZED", "Invalid authentication token.", status.HTTP_401_UNAUTHORIZED
        ) from exc
    user = db.get(User, user_id)
    if user is None:
        raise AppError("UNAUTHORIZED", "Account not found.", status.HTTP_401_UNAUTHORIZED)
    set_rls_user_context(db, user.id)
    return user


def require_role(*allowed_roles: str) -> Callable[..., User]:
    allowed = {r.lower() for r in allowed_roles}

    def _checker(current_user: User = Depends(get_current_user)) -> User:
        if (current_user.role or "user").lower() not in allowed:
            raise AppError(
                "FORBIDDEN",
                "You do not have permission to perform this action.",
                status.HTTP_403_FORBIDDEN,
            )
        return current_user

    return _checker


def require_cron_secret(
    x_cron_secret: Annotated[str | None, Header(alias="X-CRON-SECRET")] = None,
    settings: Settings = Depends(get_settings),
) -> None:
    if not x_cron_secret or not hmac.compare_digest(x_cron_secret, settings.cron_secret):
        raise AppError("UNAUTHORIZED", "Invalid or missing cron secret.", status.HTTP_401_UNAUTHORIZED)
