"""Verifies backup checksum and restores a SQLite backup into a temporary DB to validate integrity."""

from __future__ import annotations

import contextlib
import hashlib
import shutil
import sqlite3
import sys
import tempfile
from pathlib import Path


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_sqlite_backup(backup_path: Path) -> None:
    checksum_path = backup_path.with_suffix(backup_path.suffix + ".sha256")
    if checksum_path.exists():
        expected = checksum_path.read_text(encoding="utf-8").strip().split()[0]
        actual = _sha256_file(backup_path)
        if expected != actual:
            raise ValueError(f"Checksum mismatch for {backup_path}")
        print(f"Checksum OK: {actual[:16]}...")

    with tempfile.TemporaryDirectory() as tmpdir:
        restored = Path(tmpdir) / "restored.sqlite3"
        shutil.copy2(backup_path, restored)
        with contextlib.closing(sqlite3.connect(restored)) as conn:
            result = conn.execute("PRAGMA integrity_check;").fetchone()
            if not result or result[0] != "ok":
                raise RuntimeError(f"SQLite integrity check failed: {result}")
            tables = [
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
                ).fetchall()
            ]
            print(f"Restore integrity OK. Tables ({len(tables)}): {', '.join(sorted(tables))}")
            for table in sorted(tables):
                if table in {"users", "items", "documents", "subscriptions", "notifications"}:
                    count = conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
                    print(f"  {table}: {count} rows")


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python scripts/verify_restore.py <path-to-backup.sqlite3>")
        return 1
    backup_path = Path(sys.argv[1]).resolve()
    if not backup_path.exists():
        print(f"Backup file not found: {backup_path}")
        return 1
    if backup_path.suffix == ".sqlite3":
        verify_sqlite_backup(backup_path)
        return 0
    print(
        f"Non-SQLite backup ({backup_path.name}): verify with "
        "`pg_restore --list <file>` and restore into a scratch Postgres database."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
