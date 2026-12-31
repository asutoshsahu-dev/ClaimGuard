"""Creates a timestamped database backup with SHA-256 checksum.

Supports SQLite (via online backup API) and PostgreSQL (via pg_dump).
"""

from __future__ import annotations

import hashlib
import shutil
import sqlite3
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def backup_sqlite(db_url: str, out_dir: Path, stamp: str) -> Path:
    raw_path = db_url.removeprefix("sqlite:///")
    src_path = Path(raw_path).resolve()
    if not src_path.exists():
        raise FileNotFoundError(f"SQLite database not found at {src_path}")
    dest_path = out_dir / f"claimguard-{stamp}.sqlite3"
    with sqlite3.connect(src_path) as src_conn, sqlite3.connect(dest_path) as dst_conn:
        src_conn.backup(dst_conn)
    return dest_path


def backup_postgres(db_url: str, out_dir: Path, stamp: str) -> Path:
    pg_dump = shutil.which("pg_dump")
    if not pg_dump:
        raise RuntimeError("pg_dump is not installed on PATH.")
    pg_url = db_url.replace("postgresql+psycopg://", "postgresql://", 1)
    dest_path = out_dir / f"claimguard-{stamp}.dump"
    subprocess.run(
        [pg_dump, "--format=custom", "--no-owner", "--file", str(dest_path), pg_url],
        check=True,
    )
    return dest_path


def main() -> int:
    settings = get_settings()
    out_dir = Path("backups")
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    if settings.database_url.startswith("sqlite:///"):
        dest = backup_sqlite(settings.database_url, out_dir, stamp)
    elif settings.is_postgres:
        dest = backup_postgres(settings.database_url, out_dir, stamp)
    else:
        raise RuntimeError(f"Unsupported database URL scheme for backup: {settings.database_url[:20]}")

    checksum = _sha256_file(dest)
    checksum_file = dest.with_suffix(dest.suffix + ".sha256")
    checksum_file.write_text(f"{checksum}  {dest.name}\n", encoding="utf-8")
    print(f"Backup created: {dest} ({dest.stat().st_size} bytes)")
    print(f"SHA-256 written: {checksum_file}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
