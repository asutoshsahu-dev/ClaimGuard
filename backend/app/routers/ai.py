from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.errors import AppError
from app.models import AIConversation, AIMessage, Document, User, WarrantyClaim
from app.services.ai.deadline_intelligence import build_prioritized_deadlines
from app.services.ai.document_assistant import chat_with_copilot
from app.services.ai.document_classifier import classify_document
from app.services.ai.subscription_analyzer import analyze_subscriptions
from app.services.ai.warranty_claim_generator import generate_warranty_claim
from app.services.auth_service import rate_limiter
from app.services.invoice_pipeline import get_owned_document

router = APIRouter(prefix="/ai", tags=["ai"])


class ChatRequest(BaseModel):
    message: str = Field(min_length=2, max_length=1500)
    conversation_id: UUID | None = None


class ClassifyRequest(BaseModel):
    document_id: UUID


class GenerateClaimRequest(BaseModel):
    item_id: UUID
    coverage_id: UUID | None = None
    issue_description: str = Field(min_length=5, max_length=2000)
    requested_resolution: str = Field(
        default="Warranty inspection and repair or replacement", max_length=150
    )


def _serialize_message(m: AIMessage) -> dict[str, object]:
    return {
        "id": str(m.id),
        "conversation_id": str(m.conversation_id),
        "role": m.role,
        "content": m.content,
        "citations": m.citations,
        "insufficient_evidence": m.insufficient_evidence,
        "llm_used": m.llm_used,
        "created_at": m.created_at.isoformat(),
    }


def _serialize_claim(c: WarrantyClaim) -> dict[str, object]:
    return {
        "id": str(c.id),
        "item_id": str(c.item_id),
        "coverage_id": str(c.coverage_id) if c.coverage_id else None,
        "subject": c.subject,
        "issue_description": c.issue_description,
        "requested_resolution": c.requested_resolution,
        "email_draft": c.email_draft,
        "checklist": c.checklist,
        "status": c.status,
        "created_at": c.created_at.isoformat(),
    }


@router.get("/conversations")
def list_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    convs = db.scalars(
        select(AIConversation)
        .where(AIConversation.user_id == current_user.id)
        .order_by(AIConversation.updated_at.desc())
        .limit(50)
    ).all()
    return [
        {
            "id": str(c.id),
            "title": c.title,
            "created_at": c.created_at.isoformat(),
            "updated_at": c.updated_at.isoformat(),
        }
        for c in convs
    ]


@router.get("/conversations/{conversation_id}")
def get_conversation(
    conversation_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    conv = db.scalar(
        select(AIConversation)
        .options(selectinload(AIConversation.messages))
        .where(AIConversation.id == conversation_id, AIConversation.user_id == current_user.id)
    )
    if conv is None:
        raise AppError("NOT_FOUND", "Conversation not found.", status.HTTP_404_NOT_FOUND)
    return {
        "id": str(conv.id),
        "title": conv.title,
        "messages": [_serialize_message(m) for m in conv.messages],
        "created_at": conv.created_at.isoformat(),
        "updated_at": conv.updated_at.isoformat(),
    }


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(
    conversation_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    conv = db.scalar(
        select(AIConversation).where(
            AIConversation.id == conversation_id, AIConversation.user_id == current_user.id
        )
    )
    if conv is None:
        raise AppError("NOT_FOUND", "Conversation not found.", status.HTTP_404_NOT_FOUND)
    db.delete(conv)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/assistant/chat")
def assistant_chat(
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    if settings.rate_limit_enabled:
        rate_limiter.check(f"ai-chat:{current_user.id}", limit=30, window_seconds=60)
    conv, reply = chat_with_copilot(
        db,
        current_user,
        settings,
        message=payload.message,
        conversation_id=payload.conversation_id,
    )
    return {
        "conversation_id": str(conv.id),
        "conversation_title": conv.title,
        "message": _serialize_message(reply),
    }


@router.post("/document/classify")
def classify_doc(
    payload: ClassifyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    doc: Document = get_owned_document(db, current_user, payload.document_id)
    doc_type, conf, source, reason = classify_document(
        settings, filename=doc.original_filename, text=doc.extracted_text or ""
    )
    doc.document_type = doc_type
    doc.classification_confidence = conf
    doc.classification_source = source
    db.commit()
    return {
        "document_id": str(doc.id),
        "document_type": doc_type,
        "confidence": conf,
        "source": source,
        "reason": reason,
    }


@router.post("/warranty/generate-claim", status_code=status.HTTP_201_CREATED)
def generate_claim(
    payload: GenerateClaimRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    if settings.rate_limit_enabled:
        rate_limiter.check(f"ai-claim:{current_user.id}", limit=15, window_seconds=60)
    claim = generate_warranty_claim(
        db,
        current_user,
        settings,
        item_id=payload.item_id,
        coverage_id=payload.coverage_id,
        issue_description=payload.issue_description,
        requested_resolution=payload.requested_resolution,
    )
    return _serialize_claim(claim)


@router.get("/warranty/claims")
def list_claims(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    rows = db.scalars(
        select(WarrantyClaim)
        .where(WarrantyClaim.user_id == current_user.id)
        .order_by(WarrantyClaim.created_at.desc())
        .limit(50)
    ).all()
    return [_serialize_claim(r) for r in rows]


@router.post("/subscription/analyze")
def subscription_analyze(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    return analyze_subscriptions(db, current_user, settings)


@router.get("/deadlines/prioritized")
def prioritized_deadlines(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    return [
        {
            "event_type": e.event_type,
            "target_id": e.target_id,
            "item_id": e.item_id,
            "title": e.title,
            "deadline_date": e.deadline_date,
            "deadline_at": e.deadline_at,
            "days_remaining": e.days_remaining,
            "hours_remaining": e.hours_remaining,
            "amount_paise": e.amount_paise,
            "priority_score": e.priority_score,
            "priority_level": e.priority_level,
            "reasons": e.reasons,
            "action_url": e.action_url,
        }
        for e in build_prioritized_deadlines(db, current_user)
    ]
