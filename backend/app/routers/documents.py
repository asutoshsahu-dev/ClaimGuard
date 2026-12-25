from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile, status
from fastapi.responses import Response as RawResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.errors import AppError
from app.integrations.storage import get_storage_backend
from app.models import Document, DocumentExtraction, User
from app.schemas import (
    ConfirmExtractionRequest,
    DocumentExtractionOut,
    DocumentOut,
    InvoiceExtraction,
    ItemOut,
    ParseTextRequest,
)
from app.services.auth_service import rate_limiter
from app.services.date_service import local_today
from app.services.invoice_pipeline import (
    delete_document,
    get_owned_document,
    ingest_pasted_text_document,
    ingest_uploaded_document,
    process_document,
)
from app.services.purchase_service import create_item_with_coverages, serialize_item

router = APIRouter(tags=["documents"])


def _serialize_doc(doc: Document, *, duplicate: bool = False) -> DocumentOut:
    return DocumentOut(
        id=doc.id,
        item_id=doc.item_id,
        original_filename=doc.original_filename,
        mime_type=doc.mime_type,
        file_size_bytes=doc.file_size_bytes,
        document_type=doc.document_type,
        classification_confidence=doc.classification_confidence,
        classification_source=doc.classification_source,
        sha256=doc.sha256,
        processing_status=doc.processing_status,
        processing_error=doc.processing_error,
        uploaded_at=doc.uploaded_at,
        processed_at=doc.processed_at,
        duplicate_of_existing=duplicate,
        has_text=bool(doc.extracted_text),
    )


def _latest_extraction(db: Session, doc_id: UUID) -> DocumentExtraction | None:
    return db.scalar(
        select(DocumentExtraction)
        .where(DocumentExtraction.document_id == doc_id)
        .order_by(DocumentExtraction.created_at.desc())
        .limit(1)
    )


def _serialize_extraction(ext: DocumentExtraction) -> DocumentExtractionOut:
    return DocumentExtractionOut(
        document_id=ext.document_id,
        schema_version=ext.schema_version,
        model_provider=ext.model_provider,
        model_name=ext.model_name,
        extraction=InvoiceExtraction.model_validate(ext.extraction_json),
        created_at=ext.created_at,
    )


@router.get("/documents", response_model=list[DocumentOut])
def list_documents(
    q: str | None = Query(default=None, max_length=120),
    status_filter: str | None = Query(default=None, alias="status", max_length=30),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocumentOut]:
    stmt = select(Document).where(Document.user_id == current_user.id)
    if q and q.strip():
        stmt = stmt.where(Document.original_filename.ilike(f"%{q.strip()}%"))
    if status_filter:
        stmt = stmt.where(Document.processing_status == status_filter)
    docs = db.scalars(stmt.order_by(Document.uploaded_at.desc())).all()
    return [_serialize_doc(d) for d in docs]


@router.post("/documents", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DocumentOut:
    if settings.rate_limit_enabled:
        rate_limiter.check(f"upload:{current_user.id}", limit=30, window_seconds=60)
    data = await file.read(settings.max_upload_bytes + 1)
    doc, duplicate = ingest_uploaded_document(
        db, current_user, settings, filename=file.filename, data=data
    )
    if not duplicate:
        doc, _ = process_document(db, current_user, doc, settings)
    return _serialize_doc(doc, duplicate=duplicate)


@router.get("/documents/{document_id}", response_model=DocumentOut)
def get_document(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    doc = get_owned_document(db, current_user, document_id)
    return _serialize_doc(doc)


@router.get("/documents/{document_id}/download")
def download_document(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RawResponse:
    doc = get_owned_document(db, current_user, document_id)
    data = get_storage_backend(settings).read(doc.storage_key)
    safe_name = doc.original_filename.replace('"', "")
    return RawResponse(
        content=data,
        media_type=doc.mime_type,
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/documents/{document_id}/process", response_model=DocumentOut)
@router.post("/documents/{document_id}/extract", response_model=DocumentOut)
def reprocess_document(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DocumentOut:
    doc = get_owned_document(db, current_user, document_id)
    doc, _ = process_document(db, current_user, doc, settings)
    return _serialize_doc(doc)


@router.get("/documents/{document_id}/extraction", response_model=DocumentExtractionOut)
def get_document_extraction(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentExtractionOut:
    doc = get_owned_document(db, current_user, document_id)
    ext = _latest_extraction(db, doc.id)
    if ext is None:
        raise AppError(
            "EXTRACTION_NOT_FOUND",
            "No extraction is available yet for this document.",
            status.HTTP_404_NOT_FOUND,
        )
    return _serialize_extraction(ext)


@router.post(
    "/documents/{document_id}/confirm-extraction",
    response_model=ItemOut,
    status_code=status.HTTP_201_CREATED,
)
def confirm_extraction(
    document_id: UUID,
    payload: ConfirmExtractionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ItemOut:
    doc = get_owned_document(db, current_user, document_id)
    item_payload = payload.model_copy(update={"document_id": doc.id})
    item = create_item_with_coverages(db, current_user, item_payload)
    return serialize_item(item, local_today(current_user.timezone))


@router.post("/documents/{document_id}/classify", response_model=DocumentOut)
def classify_document_route(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DocumentOut:
    from app.services.ai.document_classifier import classify_document

    doc = get_owned_document(db, current_user, document_id)
    doc_type, conf, source, _reason = classify_document(
        settings,
        filename=doc.original_filename,
        text=doc.extracted_text or "",
    )
    doc.document_type = doc_type
    doc.classification_confidence = conf
    doc.classification_source = source
    db.commit()
    db.refresh(doc)
    return _serialize_doc(doc)


@router.patch("/documents/{document_id}", response_model=DocumentOut)
def patch_document(
    document_id: UUID,
    payload: dict[str, str | None],
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    from app.services.ai.document_classifier import VALID_DOCUMENT_TYPES

    doc = get_owned_document(db, current_user, document_id)
    new_type = payload.get("document_type")
    if new_type is not None:
        if new_type not in VALID_DOCUMENT_TYPES:
            raise AppError(
                "INVALID_DOCUMENT_TYPE",
                f"Document type must be one of: {', '.join(VALID_DOCUMENT_TYPES)}.",
                status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        doc.document_type = new_type
        doc.classification_source = "user"
        doc.classification_confidence = 1.0
    db.commit()
    db.refresh(doc)
    return _serialize_doc(doc)


@router.delete("/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_document(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    delete_document(db, current_user, document_id, settings)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/parse-invoice")
async def parse_invoice_file(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    """Convenience route: stores and extracts proposed fields without auto-creating a purchase."""
    if settings.rate_limit_enabled:
        rate_limiter.check(f"parse:{current_user.id}", limit=25, window_seconds=60)
    data = await file.read(settings.max_upload_bytes + 1)
    doc, duplicate = ingest_uploaded_document(
        db, current_user, settings, filename=file.filename, data=data
    )
    ext = _latest_extraction(db, doc.id) if duplicate else None
    if not duplicate or ext is None:
        doc, ext = process_document(db, current_user, doc, settings)
    return {
        "document": _serialize_doc(doc, duplicate=duplicate).model_dump(mode="json"),
        "extraction": _serialize_extraction(ext).model_dump(mode="json") if ext else None,
    }


@router.post("/parse-invoice-text")
def parse_invoice_text(
    payload: ParseTextRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    if settings.rate_limit_enabled:
        rate_limiter.check(f"parse:{current_user.id}", limit=25, window_seconds=60)
    doc, duplicate = ingest_pasted_text_document(
        db, current_user, settings, filename=payload.filename, text=payload.text
    )
    ext = _latest_extraction(db, doc.id) if duplicate else None
    if not duplicate or ext is None:
        doc, ext = process_document(db, current_user, doc, settings)
    return {
        "document": _serialize_doc(doc, duplicate=duplicate).model_dump(mode="json"),
        "extraction": _serialize_extraction(ext).model_dump(mode="json") if ext else None,
    }
