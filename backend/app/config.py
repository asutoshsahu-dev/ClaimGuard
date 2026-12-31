from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_PLACEHOLDER_SECRETS = {
    "",
    "replace_with_long_random_secret",
    "replace_with_long_random_secret_min_32_chars",
    "replace_with_long_random_cron_secret_min_32_chars",
    "changeme",
    "secret",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    app_name: str = "ClaimGuard"
    api_v1_prefix: str = "/api/v1"
    frontend_origin: str = "http://localhost:5173"

    database_url: str = "postgresql+psycopg://claimguard:claimguard@localhost:5432/claimguard"

    jwt_secret_key: str = "dev-only-insecure-jwt-secret-replace-before-prod-0123456789"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    cron_secret: str = "dev-only-insecure-cron-secret-replace-before-prod-0123456789"

    storage_backend: str = "local"
    local_storage_path: str = "./private_uploads"
    blob_read_write_token: str = ""
    max_upload_mb: int = 10

    ocr_engine: str = "tesseract"
    tesseract_cmd: str = ""

    llm_provider: str = ""
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: str = ""
    llm_model: str = ""
    llm_vision_model: str = ""
    groq_api_key: str = ""
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_model: str = ""
    groq_vision_model: str = ""
    groq_fallback_model: str = ""
    llm_timeout_seconds: float = 30.0

    embedding_provider: str = ""
    embedding_base_url: str = "https://api.openai.com/v1"
    embedding_api_key: str = ""
    embedding_model: str = ""
    embedding_dimensions: int = 1536

    email_provider: str = ""
    email_api_key: str = ""
    email_from: str = "ClaimGuard <reminders@example.com>"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""

    default_timezone: str = "Asia/Kolkata"
    reminder_timezone: str = "Asia/Kolkata"
    rate_limit_enabled: bool = True

    redis_url: str = ""
    db_pool_size: int = 5
    db_max_overflow: int = 10
    db_pool_timeout_seconds: int = 30
    db_pool_recycle_seconds: int = 1800

    cookie_secure: bool | None = None
    password_reset_ttl_minutes: int = 30
    email_verification_ttl_hours: int = 24
    mfa_issuer: str = "ClaimGuard"
    webhook_secret: str = ""
    feature_flags_json: str = "{}"
    sentry_dsn: str = ""
    otel_exporter_otlp_endpoint: str = ""
    public_app_url: str = "https://myclaimguard.vercel.app"

    @property
    def effective_cookie_secure(self) -> bool:
        if self.cookie_secure is not None:
            return self.cookie_secure
        return self.is_production

    @field_validator("database_url", mode="after")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        # Neon and other managed Postgres providers supply postgres:// or postgresql://;
        # SQLAlchemy needs the explicit psycopg v3 dialect.
        if value.startswith("postgres://"):
            return "postgresql+psycopg://" + value[len("postgres://") :]
        if value.startswith("postgresql://"):
            return "postgresql+psycopg://" + value[len("postgresql://") :]
        return value

    @field_validator("max_upload_mb")
    @classmethod
    def validate_upload_mb(cls, value: int) -> int:
        if value < 1 or value > 50:
            raise ValueError("MAX_UPLOAD_MB must be between 1 and 50")
        return value

    @field_validator("embedding_dimensions")
    @classmethod
    def validate_embedding_dims(cls, value: int) -> int:
        if value < 1 or value > 4096:
            raise ValueError("EMBEDDING_DIMENSIONS must be between 1 and 4096")
        return value

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"

    @property
    def is_postgres(self) -> bool:
        return self.database_url.startswith("postgresql")

    @property
    def storage_root(self) -> Path:
        return Path(self.local_storage_path).resolve()

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_origin.split(",") if o.strip()]

    @property
    def active_llm_provider(self) -> str:
        if self.groq_api_key and self.groq_model:
            return "groq"
        return self.llm_provider

    @property
    def active_llm_base_url(self) -> str:
        if self.groq_api_key and self.groq_model:
            return self.groq_base_url
        return self.llm_base_url

    @property
    def active_llm_api_key(self) -> str:
        if self.groq_api_key and self.groq_model:
            return self.groq_api_key
        return self.llm_api_key

    @property
    def active_llm_model(self) -> str:
        if self.groq_api_key and self.groq_model:
            return self.groq_model
        return self.llm_model

    @property
    def active_vision_model(self) -> str:
        if self.groq_api_key and self.groq_vision_model:
            return self.groq_vision_model
        return self.llm_vision_model or self.groq_vision_model

    @property
    def vision_ocr_enabled(self) -> bool:
        return bool(self.active_llm_provider and self.active_llm_api_key and self.active_vision_model)

    @property
    def llm_enabled(self) -> bool:
        return bool(
            (self.groq_api_key and self.groq_model)
            or (self.llm_provider and self.llm_api_key and self.llm_model)
        )

    @property
    def embeddings_enabled(self) -> bool:
        return bool(self.embedding_provider and self.embedding_api_key and self.embedding_model)

    @property
    def email_enabled(self) -> bool:
        provider = self.email_provider.lower()
        if provider == "resend":
            return bool(self.email_api_key and self.email_from)
        if provider == "smtp":
            return bool(self.smtp_host and self.email_from)
        return False

    def validate_startup(self) -> None:
        if self.is_production:
            if self.jwt_secret_key in _PLACEHOLDER_SECRETS or len(self.jwt_secret_key) < 32:
                raise ValueError("Production requires a strong JWT_SECRET_KEY (min 32 chars).")
            if self.cron_secret in _PLACEHOLDER_SECRETS or len(self.cron_secret) < 32:
                raise ValueError("Production requires a strong CRON_SECRET (min 32 chars).")
            if self.database_url.startswith("sqlite"):
                raise ValueError("Production must use PostgreSQL, not SQLite.")
            if not self.cors_origins or "*" in self.cors_origins:
                raise ValueError("Production CORS FRONTEND_ORIGIN must list explicit origins.")


@lru_cache
def get_settings() -> Settings:
    return Settings()
