from fastapi import APIRouter, Depends, Header, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.errors import AppError
from app.observability import metrics
from app.routers.platform import verify_metrics_token
from app.services.cache import cache
from app.services.invoice_pipeline import is_ocr_available

router = APIRouter(tags=["operations"])


@router.get("/health")
def health(settings: Settings = Depends(get_settings)) -> dict[str, object]:
    return {
        "status": "ok",
        "service": settings.app_name,
        "env": settings.app_env,
        "features": {
            "llm_enabled": settings.llm_enabled,
            "embeddings_enabled": settings.embeddings_enabled,
            "ocr_available": is_ocr_available(settings),
            "email_enabled": settings.email_enabled,
            "redis_enabled": cache.is_redis_connected,
        },
    }


@router.get("/ready")
def ready(db: Session = Depends(get_db)) -> JSONResponse:
    try:
        db.execute(text("SELECT 1"))
        redis_ok = cache.ping() if cache.is_redis_connected else None
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={"status": "ready", "database": "ok", "redis": redis_ok},
        )
    except Exception:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "unavailable", "detail": "Database connection check failed."},
        )


@router.get("/metrics")
def operational_metrics(
    x_cron_secret: str | None = Header(default=None, alias="X-CRON-SECRET"),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    if not verify_metrics_token(x_cron_secret, settings):
        raise AppError("UNAUTHORIZED", "Invalid or missing cron secret.", status.HTTP_401_UNAUTHORIZED)
    return metrics.snapshot()
