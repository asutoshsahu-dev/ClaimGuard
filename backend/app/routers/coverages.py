from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user
from app.models import User
from app.schemas import CoverageOut, CoverageUpdate
from app.services.date_service import local_today
from app.services.purchase_service import delete_coverage, serialize_coverage, update_coverage

router = APIRouter(prefix="/coverages", tags=["coverages"])


@router.patch("/{coverage_id}", response_model=CoverageOut)
def patch_coverage(
    coverage_id: UUID,
    payload: CoverageUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CoverageOut:
    cov = update_coverage(db, current_user, coverage_id, payload)
    return serialize_coverage(cov, local_today(current_user.timezone))


@router.delete("/{coverage_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_coverage(
    coverage_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    delete_coverage(db, current_user, coverage_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
