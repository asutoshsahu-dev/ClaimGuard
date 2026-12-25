import uuid
from pathlib import Path
from typing import Protocol

from app.config import Settings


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
        safe_ext = "".join(ch for ch in extension.lower() if ch.isalnum() or ch == ".")
        if safe_ext and not safe_ext.startswith("."):
            safe_ext = f".{safe_ext}"
        if safe_ext not in {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".txt"}:
            safe_ext = ".bin"
        key = f"{user_id.hex}/{uuid.uuid4().hex}{safe_ext}"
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


def get_storage_backend(settings: Settings) -> StorageBackend:
    # shortcut: local storage only; add S3StorageBackend with boto3 when deploying to stateless hosts
    return LocalStorageBackend(settings.storage_root)
