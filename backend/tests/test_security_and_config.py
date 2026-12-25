import pytest

from app.config import Settings
from app.errors import AppError
from app.services.auth_service import hash_password, rate_limiter


def test_production_startup_rejects_weak_config() -> None:
    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        Settings(
            app_env="production",
            database_url="postgresql+psycopg://u:p@db:5432/cg",
            jwt_secret_key="changeme",
            cron_secret="x" * 40,
            frontend_origin="https://claimguard.example.com",
        ).validate_startup()

    with pytest.raises(ValueError, match="CRON_SECRET"):
        Settings(
            app_env="production",
            database_url="postgresql+psycopg://u:p@db:5432/cg",
            jwt_secret_key="j" * 40,
            cron_secret="short",
            frontend_origin="https://claimguard.example.com",
        ).validate_startup()

    with pytest.raises(ValueError, match="SQLite"):
        Settings(
            app_env="production",
            database_url="sqlite:///./prod.db",
            jwt_secret_key="j" * 40,
            cron_secret="c" * 40,
            frontend_origin="https://claimguard.example.com",
        ).validate_startup()

    with pytest.raises(ValueError, match="explicit origins"):
        Settings(
            app_env="production",
            database_url="postgresql+psycopg://u:p@db:5432/cg",
            jwt_secret_key="j" * 40,
            cron_secret="c" * 40,
            frontend_origin="*",
        ).validate_startup()

    # Valid production config passes
    Settings(
        app_env="production",
        database_url="postgresql+psycopg://u:p@db:5432/cg",
        jwt_secret_key="j" * 40,
        cron_secret="c" * 40,
        frontend_origin="https://claimguard.example.com",
    ).validate_startup()


def test_rate_limiter_blocks_excess_requests() -> None:
    rate_limiter.reset()
    rate_limiter.check("test-bucket", limit=2, window_seconds=60)
    rate_limiter.check("test-bucket", limit=2, window_seconds=60)
    with pytest.raises(AppError) as exc_info:
        rate_limiter.check("test-bucket", limit=2, window_seconds=60)
    assert exc_info.value.status_code == 429
    rate_limiter.reset()


def test_password_hash_is_argon2id() -> None:
    hashed = hash_password("StrongPassword123!")
    assert hashed.startswith("$argon2id$")
    assert "StrongPassword123!" not in hashed
