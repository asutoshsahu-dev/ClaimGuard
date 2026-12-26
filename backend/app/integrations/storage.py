import os
import uuid
from pathlib import Path
from typing import Protocol

from app.config import Settings

_ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".txt"}


def _safe_extension(extension: str) -> str:
    safe_ext = "".join(ch for ch in extension.lower() if ch.isalnum() or ch == ".")
    if safe_ext and not safe_ext.startswith("."):
        safe_ext = f".{safe_ext}"
    if safe_ext not in _ALLOWED_EXTENSIONS:
        safe_ext = ".bin"
    return safe_ext


def _build_key(user_id: uuid.UUID, extension: str) -> str:
    return f"{user_id.hex}/{uuid.uuid4().hex}{_safe_extension(extension)}"


class StorageBackend(Protocol):
    def save(self, user_id: uuid.UUID, extension: str, data: bytes) -> str: ...
    def read(self, storage_key: str) -> bytes: ...
    def delete(self, storage_key: str) -> None: ...


class LocalStorageBackend:
    """Private filesystem storage outside any public web root; blocks path traversal."""

    def __init__(self, root: Path) -> None:
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _resolve_safe(self, storage_key: str) -> Path:
        candidate = (self.root / storage_key).resolve()
        if candidate != self.root and self.root not in candidate.parents:
            raise ValueError("Invalid storage key")
        return candidate

    def save(self, user_id: uuid.UUID, extension: str, data: bytes) -> str:
        key = _build_key(user_id, extension)
        target = self._resolve_safe(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return key

    def read(self, storage_key: str) -> bytes:
        target = self._resolve_safe(storage_key)
        return target.read_bytes()

    def delete(self, storage_key: str) -> None:
        target = self._resolve_safe(storage_key)
        if target.exists():
            target.unlink()


class VercelBlobStorageBackend:
    """Private Vercel Blob storage for stateless serverless deployments."""

    def __init__(self, token: str = "") -> None:
        # Ensure SDK picks up configured token when provided outside default env wiring.
        if token and not os.environ.get("BLOB_READ_WRITE_TOKEN"):
            os.environ["BLOB_READ_WRITE_TOKEN"] = token

    @staticmethod
    def _validate_key(storage_key: str) -> str:
        cleaned = storage_key.lstrip("/")
        if not cleaned or ".." in Path(cleaned).parts:
            raise ValueError("Invalid storage key")
        return cleaned

    def save(self, user_id: uuid.UUID, extension: str, data: bytes) -> str:
        from vercel.blob import sync as blob

        key = _build_key(user_id, extension)
        blob.put_blob(
            key,
            data,
            access="private",
            content_length=len(data),
            add_random_suffix=False,
            allow_overwrite=True,
        )
        return key

    def read(self, storage_key: str) -> bytes:
        from vercel.blob import sync as blob

        key = self._validate_key(storage_key)
        return blob.get_blob(key, access="private").body

    def delete(self, storage_key: str) -> None:
        from vercel.blob import sync as blob

        key = self._validate_key(storage_key)
        blob.delete_blob(key)


def get_storage_backend(settings: Settings) -> StorageBackend:
    if settings.storage_backend.lower() in {"vercel_blob", "blob"}:
        return VercelBlobStorageBackend(token=settings.blob_read_write_token)
    return LocalStorageBackend(settings.storage_root)
