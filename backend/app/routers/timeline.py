from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.models import User
from app.schemas import DashboardBootstrapOut, DashboardSummary, TimelineEvent
from app.services.timeline_service import (
    build_dashboard_bootstrap,
    build_dashboard_summary,
    build_timeline_events,
)

router = APIRouter(tags=["timeline"])


@router.get("/timeline", response_model=list[TimelineEvent])
def get_timeline(
    include_expired: bool = True,
    event_type: str | None = Query(default=None, pattern="^(return|warranty|subscription)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TimelineEvent]:
    return build_timeline_events(
        db, current_user, include_expired=include_expired, event_type=event_type
    )


@router.get("/timeline/upcoming", response_model=list[TimelineEvent])
def get_upcoming_timeline(
    event_type: str | None = Query(default=None, pattern="^(return|warranty|subscription)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TimelineEvent]:
    return build_timeline_events(
        db, current_user, include_expired=False, event_type=event_type
    )


@router.get("/dashboard/summary", response_model=DashboardSummary)
def get_dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DashboardSummary:
    return build_dashboard_summary(db, current_user, settings)


@router.get("/dashboard/bootstrap", response_model=DashboardBootstrapOut)
def get_dashboard_bootstrap(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DashboardBootstrapOut:
    return build_dashboard_bootstrap(db, current_user, settings)


@router.get("/dashboard/protection-overview")
def get_protection_overview(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    from app.services.ai.protection_report import build_protection_overview

    return build_protection_overview(db, current_user, settings)
