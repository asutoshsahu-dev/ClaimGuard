from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.models import User
from app.schemas import AskRequest, AskResponse, SearchResponse
from app.services.auth_service import rate_limiter
from app.services.rag_service import ask_documents, search_vault

router = APIRouter(tags=["assistant"])


@router.get("/search", response_model=SearchResponse)
def search(
    q: str = Query(default="", max_length=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SearchResponse:
    return search_vault(db, current_user, q, settings)


@router.post("/assistant/ask", response_model=AskResponse)
def ask(
    payload: AskRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AskResponse:
    if settings.rate_limit_enabled:
        rate_limiter.check(f"assistant:{current_user.id}", limit=25, window_seconds=60)
    return ask_documents(
        db, current_user, payload.question, settings, document_id=payload.document_id
    )
