"""CLI wrapper to run the idempotent ClaimGuard reminder job."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings
from app.database import get_session_factory
from app.services.reminder_service import run_reminder_job


def main() -> None:
    settings = get_settings()
    with get_session_factory()() as db:
        result = run_reminder_job(db, settings)
        print(result.model_dump_json(indent=2))


if __name__ == "__main__":
    main()
