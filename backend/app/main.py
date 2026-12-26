import logging
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.errors import AppError, app_error_handler, validation_error_handler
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
    subscriptions,
    timeline,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("claimguard")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    settings.validate_startup()
    if settings.storage_backend == "local":
        settings.storage_root.mkdir(parents=True, exist_ok=True)
    logger.info(
        "Starting %s (env=%s, llm=%s, embeddings=%s, email=%s)",
        settings.app_name,
        settings.app_env,
        settings.llm_enabled,
        settings.embeddings_enabled,
        settings.email_enabled,
    )
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="ClaimGuard API",
        version="0.1.0",
        description="Purchase, warranty, document, and subscription protection API.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-CRON-SECRET"],
    )

    @app.middleware("http")
    async def request_context_middleware(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response

    app.add_exception_handler(AppError, app_error_handler)  # type: ignore[arg-type]
    app.add_exception_handler(RequestValidationError, validation_error_handler)  # type: ignore[arg-type]

    app.include_router(health.router)
    api = settings.api_v1_prefix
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
