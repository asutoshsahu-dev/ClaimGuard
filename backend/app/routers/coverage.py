from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.models import Item, User, WarrantyCoverage
from app.services.date_service import days_remaining, local_today
from app.services.invoice_pipeline import is_ocr_available
from app.services.purchase_service import get_owned_item, serialize_coverage

router = APIRouter(tags=["coverage"])

ReturnStatus = Literal[
    "not_started",
    "eligible",
    "return_requested",
    "returned",
    "refunded",
    "deadline_passed",
    "needs_verification",
]


class ReturnUpdateRequest(BaseModel):
    return_deadline_date: date | None = None
    return_status: ReturnStatus | None = None
    return_instructions: str | None = Field(default=None, max_length=2000)


@router.get("/warranties")
def list_all_warranties(
    status_filter: str | None = Query(default=None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    today = local_today(current_user.timezone)
    rows = db.execute(
        select(WarrantyCoverage, Item)
        .join(Item, WarrantyCoverage.item_id == Item.id)
        .where(Item.user_id == current_user.id, Item.archived_at.is_(None))
        .order_by(WarrantyCoverage.expires_on.asc())
    ).all()
    out: list[dict[str, object]] = []
    for cov, item in rows:
        serialized = serialize_coverage(cov, today).model_dump(mode="json")
        if status_filter and serialized["computed_status"] != status_filter:
            continue
        serialized["item_name"] = item.name
        serialized["item_brand"] = item.brand
        serialized["merchant"] = item.merchant
        out.append(serialized)
    return out


@router.get("/returns")
def list_all_returns(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    today = local_today(current_user.timezone)
    items = db.scalars(
        select(Item)
        .options(selectinload(Item.coverages))
        .where(
            Item.user_id == current_user.id,
            Item.archived_at.is_(None),
            Item.return_deadline_date.is_not(None),
        )
        .order_by(Item.return_deadline_date.asc())
    ).all()
    out: list[dict[str, object]] = []
    for item in items:
        assert item.return_deadline_date is not None
        diff = days_remaining(item.return_deadline_date, today)
        derived_status = item.return_status
        if derived_status == "not_started" and diff < 0:
            derived_status = "deadline_passed"
        out.append(
            {
                "item_id": str(item.id),
                "item_name": item.name,
                "merchant": item.merchant,
                "purchase_date": item.purchase_date.isoformat(),
                "return_deadline_date": item.return_deadline_date.isoformat(),
                "return_policy_type": item.return_policy_type or "return",
                "return_policy_source": item.return_policy_source,
                "return_status": derived_status,
                "return_instructions": item.return_instructions,
                "days_remaining": diff,
                "price_paise": item.price_paise,
                "currency": item.currency,
            }
        )
    return out


@router.patch("/returns/{item_id}")
def update_return(
    item_id: UUID,
    payload: ReturnUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    item = get_owned_item(db, current_user, item_id)
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(item, k, v)
    db.commit()
    db.refresh(item)
    today = local_today(current_user.timezone)
    diff = days_remaining(item.return_deadline_date, today) if item.return_deadline_date else None
    return {
        "item_id": str(item.id),
        "return_deadline_date": item.return_deadline_date.isoformat() if item.return_deadline_date else None,
        "return_status": item.return_status,
        "return_instructions": item.return_instructions,
        "days_remaining": diff,
    }


@router.get("/system/status")
def system_status(
    _current_user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    """Operational diagnostics shown under Settings instead of the customer Dashboard."""
    return {
        "llm_enabled": settings.llm_enabled,
        "llm_provider": settings.active_llm_provider or "heuristic_fallback",
        "llm_model": settings.active_llm_model or "regex-v1",
        "embeddings_enabled": settings.embeddings_enabled,
        "ocr_available": is_ocr_available(settings),
        "email_enabled": settings.email_enabled,
        "storage_backend": settings.storage_backend,
        "database_dialect": "postgresql" if settings.is_postgres else "sqlite",
    }
