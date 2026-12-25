from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import require_cron_secret
from app.schemas import JobRunResult
from app.services.reminder_service import run_reminder_job

router = APIRouter(prefix="/jobs", tags=["jobs"])


@router.post("/run-reminders", response_model=JobRunResult, dependencies=[Depends(require_cron_secret)])
def trigger_reminders(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> JobRunResult:
    return run_reminder_job(db, settings)
