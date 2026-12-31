import io
import sys
from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import Session

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings
from app.database import Base, get_db, get_engine, get_session_factory, reset_db_engine
from app.main import create_app
from app.observability import metrics
from app.services.auth_service import rate_limiter
from app.services.cache import cache
from app.services.circuit_breaker import email_circuit, llm_circuit


def make_minimal_pdf(pages_lines: list[list[str]]) -> bytes:
    def esc(t: str) -> str:
        return t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    objects: list[bytes] = [
        b"",
        b"",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    page_ids: list[int] = []
    for lines in pages_lines:
        parts = ["BT", "/F1 11 Tf", "50 760 Td", "15 TL"]
        for line in lines:
            parts.append(f"({esc(line)}) Tj T*")
        parts.append("ET")
        stream = "\n".join(parts).encode("latin-1", errors="replace")
        cid = len(objects) + 1
        objects.append(f"<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"\nendstream")
        pid = len(objects) + 1
        page_ids.append(pid)
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {cid} 0 R >>".encode("ascii")
        )
    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for idx, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out.extend(f"{idx} 0 obj\n".encode("ascii") + obj + b"\nendobj\n")
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(out)


def make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 32), color=(255, 255, 255)).save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture()
def test_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Generator[dict[str, str], None, None]:
    db_path = tmp_path / "test_claimguard.db"
    storage_path = tmp_path / "uploads"
    db_url = f"sqlite:///{db_path.as_posix()}"
    env = {
        "APP_ENV": "test",
        "DATABASE_URL": db_url,
        "JWT_SECRET_KEY": "test-jwt-secret-key-minimum-32-chars-ok",
        "CRON_SECRET": "test-cron-secret-key-minimum-32-chars-ok",
        "LOCAL_STORAGE_PATH": str(storage_path),
        "MAX_UPLOAD_MB": "1",
        "RATE_LIMIT_ENABLED": "false",
        "LLM_PROVIDER": "",
        "EMBEDDING_PROVIDER": "",
        "EMAIL_PROVIDER": "",
    }
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    get_settings.cache_clear()
    rate_limiter.reset()
    cache.close()
    metrics.reset()
    llm_circuit.reset()
    email_circuit.reset()
    reset_db_engine(db_url)
    Base.metadata.create_all(bind=get_engine())
    yield env
    Base.metadata.drop_all(bind=get_engine())
    reset_db_engine()
    get_settings.cache_clear()


@pytest.fixture()
def db_session(test_env: dict[str, str]) -> Generator[Session, None, None]:
    with get_session_factory()() as session:
        yield session


@pytest.fixture()
def client(test_env: dict[str, str]) -> Generator[TestClient, None, None]:
    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        with get_session_factory()() as session:
            yield session

    app.dependency_overrides[get_db] = _override_db
    with TestClient(app) as c:
        yield c


def register_and_headers(client: TestClient, email: str, name: str = "Test User") -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={"name": name, "email": email, "password": "StrongPassword123!"},
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
