from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response as RawResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.errors import AppError
from app.integrations.storage import get_storage_backend
from app.models import Document, DocumentExtraction, Item, User, utcnow
from app.schemas import (
    ConfirmExtractionRequest,
    DocumentExtractionOut,
    DocumentOut,
    DocumentUpdate,
    InvoiceExtraction,
    ItemOut,
    ParseTextRequest,
)
from app.services.auth_service import rate_limiter
from app.services.cache import cache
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


def _safe_header_filename(name: str) -> str:
    return name.replace('"', "").replace("\r", "").replace("\n", "").replace(";", "_") or "document"


def _serialize_doc(
    doc: Document,
    *,
    duplicate: bool = False,
    item_name: str | None = None,
    extraction_meta: tuple[str | None, str | None] | None = None,
) -> DocumentOut:
    return DocumentOut(
        id=doc.id,
        item_id=doc.item_id,
        item_name=item_name,
        original_filename=doc.original_filename,
        mime_type=doc.mime_type,
        file_size_bytes=doc.file_size_bytes,
        document_type=doc.document_type,
        classification_confidence=doc.classification_confidence,
        classification_source=doc.classification_source,
        sha256=doc.sha256,
        processing_status=doc.processing_status,
        processing_error=doc.processing_error,
        notes=doc.notes,
        uploaded_at=doc.uploaded_at,
        processed_at=doc.processed_at,
        duplicate_of_existing=duplicate,
        has_text=bool(doc.extracted_text),
        has_extraction=extraction_meta is not None,
        extraction_provider=extraction_meta[0] if extraction_meta else None,
        extraction_model=extraction_meta[1] if extraction_meta else None,
    )


def _doc_context_maps(
    db: Session, user_id: UUID, docs: list[Document]
) -> tuple[dict[UUID, str], dict[UUID, tuple[str | None, str | None]], dict[UUID, tuple[UUID, str]]]:
    if not docs:
        return {}, {}, {}
    doc_ids = [d.id for d in docs]
    item_ids = [d.item_id for d in docs if d.item_id is not None]
    item_names: dict[UUID, str] = {}
    if item_ids:
        for iid, iname in db.execute(
            select(Item.id, Item.name).where(Item.user_id == user_id, Item.id.in_(item_ids))
        ):
            item_names[iid] = iname
    fallback_by_doc: dict[UUID, tuple[UUID, str]] = {}
    for iid, iname, linked_doc_id in db.execute(
        select(Item.id, Item.name, Item.document_id).where(
            Item.user_id == user_id, Item.document_id.in_(doc_ids)
        )
    ):
        if linked_doc_id is not None and linked_doc_id not in fallback_by_doc:
            fallback_by_doc[linked_doc_id] = (iid, iname)
    extraction_meta: dict[UUID, tuple[str | None, str | None]] = {}
    for d_id, provider, model in db.execute(
        select(
            DocumentExtraction.document_id,
            DocumentExtraction.model_provider,
            DocumentExtraction.model_name,
        )
        .where(DocumentExtraction.document_id.in_(doc_ids))
        .order_by(DocumentExtraction.created_at.desc())
    ):
        if d_id not in extraction_meta:
            extraction_meta[d_id] = (provider, model)
    return item_names, extraction_meta, fallback_by_doc


def _serialize_doc_with_context(db: Session, user_id: UUID, doc: Document, *, duplicate: bool = False) -> DocumentOut:
    item_names, ext_map, fallback = _doc_context_maps(db, user_id, [doc])
    resolved_item_id = doc.item_id
    resolved_item_name = item_names.get(doc.item_id) if doc.item_id else None
    if resolved_item_name is None and doc.id in fallback:
        resolved_item_id, resolved_item_name = fallback[doc.id]
    out = _serialize_doc(
        doc,
        duplicate=duplicate,
        item_name=resolved_item_name,
        extraction_meta=ext_map.get(doc.id),
    )
    if out.item_id is None and resolved_item_id is not None:
        out.item_id = resolved_item_id
    return out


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
    document_type: str | None = Query(default=None, max_length=40),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocumentOut]:
    stmt = select(Document).where(Document.user_id == current_user.id)
    if q and q.strip():
        stmt = stmt.where(Document.original_filename.ilike(f"%{q.strip()}%"))
    if status_filter:
        stmt = stmt.where(Document.processing_status == status_filter)
    if document_type:
        stmt = stmt.where(Document.document_type == document_type)
    docs = db.scalars(
        stmt.order_by(Document.uploaded_at.desc()).offset(offset).limit(limit)
    ).all()
    item_names, ext_map, fallback = _doc_context_maps(db, current_user.id, list(docs))
    results: list[DocumentOut] = []
    for d in docs:
        resolved_item_id = d.item_id
        resolved_item_name = item_names.get(d.item_id) if d.item_id else None
        if resolved_item_name is None and d.id in fallback:
            resolved_item_id, resolved_item_name = fallback[d.id]
        out = _serialize_doc(
            d,
            item_name=resolved_item_name,
            extraction_meta=ext_map.get(d.id),
        )
        if out.item_id is None and resolved_item_id is not None:
            out.item_id = resolved_item_id
        results.append(out)
    return results


@router.post("/documents", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    item_id: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DocumentOut:
    if settings.rate_limit_enabled:
        rate_limiter.check(f"upload:{current_user.id}", limit=30, window_seconds=60)
    linked_item: Item | None = None
    if item_id and item_id.strip():
        try:
            parsed_item_id = UUID(item_id.strip())
        except ValueError as exc:
            raise AppError(
                "INVALID_ITEM_ID", "Invalid purchase identifier.", status.HTTP_400_BAD_REQUEST
            ) from exc
        linked_item = db.scalar(
            select(Item).where(Item.id == parsed_item_id, Item.user_id == current_user.id)
        )
        if linked_item is None:
            raise AppError("NOT_FOUND", "Purchase not found.", status.HTTP_404_NOT_FOUND)
    data = await file.read(settings.max_upload_bytes + 1)

    def _ingest_and_process() -> DocumentOut:
        doc, duplicate = ingest_uploaded_document(
            db, current_user, settings, filename=file.filename, data=data
        )
        if linked_item is not None and doc.item_id != linked_item.id:
            doc.item_id = linked_item.id
            db.commit()
            db.refresh(doc)
        if not duplicate:
            doc, _ = process_document(db, current_user, doc, settings)
        return _serialize_doc_with_context(db, current_user.id, doc, duplicate=duplicate)

    return await run_in_threadpool(_ingest_and_process)


@router.get("/documents/{document_id}", response_model=DocumentOut)
def get_document(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    doc = get_owned_document(db, current_user, document_id)
    return _serialize_doc_with_context(db, current_user.id, doc)


@router.get("/documents/{document_id}/preview")
def preview_document(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RawResponse:
    doc = get_owned_document(db, current_user, document_id)
    data = get_storage_backend(settings).read(doc.storage_key)
    safe_name = _safe_header_filename(doc.original_filename)
    return RawResponse(
        content=data,
        media_type=doc.mime_type,
        headers={
            "Content-Disposition": f'inline; filename="{safe_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=60",
        },
    )


@router.get("/documents/{document_id}/download")
def download_document(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RawResponse:
    doc = get_owned_document(db, current_user, document_id)
    data = get_storage_backend(settings).read(doc.storage_key)
    safe_name = _safe_header_filename(doc.original_filename)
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
    return _serialize_doc_with_context(db, current_user.id, doc)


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
    cache.delete_prefix(f"dash:{current_user.id}:")
    db.refresh(doc)
    return _serialize_doc_with_context(db, current_user.id, doc)


@router.patch("/documents/{document_id}", response_model=DocumentOut)
def patch_document(
    document_id: UUID,
    payload: DocumentUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentOut:
    from app.services.ai.document_classifier import VALID_DOCUMENT_TYPES

    doc = get_owned_document(db, current_user, document_id)
    fields = payload.model_fields_set

    if "original_filename" in fields and payload.original_filename is not None:
        cleaned = (
            payload.original_filename.replace("/", " ")
            .replace("\\", " ")
            .replace("\r", "")
            .replace("\n", "")
            .replace("\x00", "")
            .strip()
        )
        if not cleaned:
            raise AppError(
                "INVALID_FILENAME",
                "Filename cannot be empty.",
                status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        doc.original_filename = cleaned[:255]

    if "document_type" in fields and payload.document_type is not None:
        if payload.document_type not in VALID_DOCUMENT_TYPES:
            raise AppError(
                "INVALID_DOCUMENT_TYPE",
                f"Document type must be one of: {', '.join(VALID_DOCUMENT_TYPES)}.",
                status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        doc.document_type = payload.document_type
        doc.classification_source = "user"
        doc.classification_confidence = 1.0

    if "notes" in fields:
        note_text = payload.notes.strip() if payload.notes is not None else ""
        doc.notes = note_text or None

    if "item_id" in fields:
        if payload.item_id is None:
            doc.item_id = None
            for old_item in db.scalars(
                select(Item).where(Item.user_id == current_user.id, Item.document_id == doc.id)
            ):
                old_item.document_id = None
        else:
            target_item = db.scalar(
                select(Item).where(Item.id == payload.item_id, Item.user_id == current_user.id)
            )
            if target_item is None:
                raise AppError("NOT_FOUND", "Purchase not found.", status.HTTP_404_NOT_FOUND)
            for old_item in db.scalars(
                select(Item).where(
                    Item.user_id == current_user.id,
                    Item.document_id == doc.id,
                    Item.id != target_item.id,
                )
            ):
                old_item.document_id = None
            doc.item_id = target_item.id

    if "processing_status" in fields and payload.processing_status is not None:
        if doc.processing_status == "failed" and payload.processing_status == "completed":
            raise AppError(
                "INVALID_STATUS_TRANSITION",
                "Failed documents must be re-scanned before marking as reviewed.",
                status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        doc.processing_status = payload.processing_status
        if payload.processing_status == "completed" and doc.processed_at is None:
            doc.processed_at = utcnow()

    db.commit()
    cache.delete_prefix(f"dash:{current_user.id}:")
    db.refresh(doc)
    return _serialize_doc_with_context(db, current_user.id, doc)


@router.delete("/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_document(
    document_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    delete_document(db, current_user, document_id, settings)
    cache.delete_prefix(f"dash:{current_user.id}:")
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

    def _parse() -> dict[str, object]:
        doc, duplicate = ingest_uploaded_document(
            db, current_user, settings, filename=file.filename, data=data
        )
        ext = _latest_extraction(db, doc.id) if duplicate else None
        if not duplicate or ext is None:
            doc, ext = process_document(db, current_user, doc, settings)
        return {
            "document": _serialize_doc_with_context(
                db, current_user.id, doc, duplicate=duplicate
            ).model_dump(mode="json"),
            "extraction": _serialize_extraction(ext).model_dump(mode="json") if ext else None,
        }

    return await run_in_threadpool(_parse)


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
        "document": _serialize_doc_with_context(
            db, current_user.id, doc, duplicate=duplicate
        ).model_dump(mode="json"),
        "extraction": _serialize_extraction(ext).model_dump(mode="json") if ext else None,
    }
