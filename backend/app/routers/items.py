from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user
from app.models import User
from app.schemas import (
    ClaimPackOut,
    CoverageCreate,
    CoverageOut,
    ItemCreate,
    ItemOut,
    ItemUpdate,
    PaginatedItems,
)
from app.services.claim_pack_service import build_claim_pack
from app.services.date_service import local_today
from app.services.purchase_service import (
    add_coverage,
    create_item_with_coverages,
    delete_item,
    get_owned_item,
    list_items,
    serialize_coverage,
    serialize_item,
    update_item,
)

router = APIRouter(prefix="/items", tags=["items"])


@router.get("", response_model=PaginatedItems)
def get_items(
    q: str | None = Query(default=None, max_length=120),
    category: str | None = Query(default=None, max_length=60),
    include_archived: bool = False,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedItems:
    return list_items(
        db,
        current_user,
        q=q,
        category=category,
        include_archived=include_archived,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=ItemOut, status_code=status.HTTP_201_CREATED)
def create_item(
    payload: ItemCreate,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ItemOut:
    item = create_item_with_coverages(
        db,
        current_user,
        payload,
        idempotency_key=idempotency_key.strip()[:128] if idempotency_key else None,
    )
    return serialize_item(item, local_today(current_user.timezone))


@router.get("/{item_id}", response_model=ItemOut)
def get_item(
    item_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ItemOut:
    item = get_owned_item(db, current_user, item_id)
    return serialize_item(item, local_today(current_user.timezone))


@router.patch("/{item_id}", response_model=ItemOut)
def patch_item(
    item_id: UUID,
    payload: ItemUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ItemOut:
    item = update_item(db, current_user, item_id, payload)
    return serialize_item(item, local_today(current_user.timezone))


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_item(
    item_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    delete_item(db, current_user, item_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{item_id}/coverages", response_model=CoverageOut, status_code=status.HTTP_201_CREATED)
def create_coverage(
    item_id: UUID,
    payload: CoverageCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CoverageOut:
    cov = add_coverage(db, current_user, item_id, payload)
    return serialize_coverage(cov, local_today(current_user.timezone))


@router.get("/{item_id}/claim-pack", response_model=ClaimPackOut)
def get_claim_pack(
    item_id: UUID,
    coverage_id: UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ClaimPackOut:
    return build_claim_pack(db, current_user, item_id, coverage_id=coverage_id)
