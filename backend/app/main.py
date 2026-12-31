import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import get_engine
from app.errors import AppError, app_error_handler, validation_error_handler
from app.observability import configure_logging, init_optional_telemetry, metrics
from app.routers import (
    ai,
    assistant,
    auth,
    coverage,
    coverages,
    documents,
    health,
    insights,
    items,
    jobs,
    notifications,
    platform,
    subscriptions,
    timeline,
)
from app.services.cache import cache

logger = logging.getLogger("claimguard")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    configure_logging(settings)
    settings.validate_startup()
    cache.configure(settings)
    init_optional_telemetry(settings)
    if settings.storage_backend == "local":
        settings.storage_root.mkdir(parents=True, exist_ok=True)
    logger.info(
        "Starting %s (env=%s, llm=%s, embeddings=%s, email=%s, redis=%s)",
        settings.app_name,
        settings.app_env,
        settings.llm_enabled,
        settings.embeddings_enabled,
        settings.email_enabled,
        cache.is_redis_connected,
    )
    try:
        yield
    finally:
        logger.info("Shutting down %s gracefully.", settings.app_name)
        cache.close()
        get_engine().dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings)
    app = FastAPI(
        title="ClaimGuard API",
        version="1.0.0",
        description="Purchase, warranty, document, and subscription protection API.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "Idempotency-Key",
            "X-CRON-SECRET",
            "X-Requested-With",
            "X-Webhook-Signature",
        ],
    )

    @app.middleware("http")
    async def request_context_middleware(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        request.state.request_id = request_id
        started = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000.0, 2)

        route = request.scope.get("route")
        route_path = getattr(route, "path", request.url.path)
        metrics.record(f"{request.method} {route_path}", duration_ms, response.status_code)

        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
        )
        if settings.is_production:
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains; preload"
            )

        logger.info(
            "http_request",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": route_path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        return response

    app.add_exception_handler(AppError, app_error_handler)  # type: ignore[arg-type]
    app.add_exception_handler(RequestValidationError, validation_error_handler)  # type: ignore[arg-type]

    app.include_router(health.router)
    api = settings.api_v1_prefix
    app.include_router(platform.router, prefix=api)
    app.include_router(auth.router, prefix=api)
    app.include_router(items.router, prefix=api)
    app.include_router(coverages.router, prefix=api)
    app.include_router(documents.router, prefix=api)
    app.include_router(subscriptions.router, prefix=api)
    app.include_router(timeline.router, prefix=api)
    app.include_router(notifications.router, prefix=api)
    app.include_router(assistant.router, prefix=api)
    app.include_router(ai.router, prefix=api)
    app.include_router(coverage.router, prefix=api)
    app.include_router(insights.router, prefix=api)
    app.include_router(jobs.router, prefix=api)

    return app


app = create_app()
