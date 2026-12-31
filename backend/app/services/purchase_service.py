import hashlib
import json
import math
import uuid
from datetime import date

from fastapi import status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.errors import AppError
from app.models import AuditLog, Document, IdempotencyKey, Item, User, WarrantyCoverage, utcnow
from app.schemas import (
    CoverageCreate,
    CoverageOut,
    CoverageUpdate,
    ItemCreate,
    ItemOut,
    ItemUpdate,
    PaginatedItems,
)
from app.services.cache import cache
from app.services.date_service import (
    add_calendar_months,
    calculate_return_deadline,
    days_remaining,
    local_today,
)


def compute_coverage_expiry(start: date, duration_months: int | None, explicit_expiry: date | None) -> date:
    if explicit_expiry is not None:
        return explicit_expiry
    assert duration_months is not None
    return add_calendar_months(start, duration_months)


def serialize_coverage(cov: WarrantyCoverage, today: date) -> CoverageOut:
    remaining = days_remaining(cov.expires_on, today)
    if cov.status in {"claimed", "void"}:
        computed = cov.status
    elif remaining < 0:
        computed = "expired"
    elif remaining < 15:
        computed = "expiring_soon"
    else:
        computed = "active"
    return CoverageOut(
        id=cov.id,
        item_id=cov.item_id,
        part_name=cov.part_name,
        provider=cov.provider,
        coverage_type=cov.coverage_type,
        exclusions=cov.exclusions,
        claim_contact=cov.claim_contact,
        coverage_start_date=cov.coverage_start_date,
        duration_months=cov.duration_months,
        expires_on=cov.expires_on,
        source_type=cov.source_type,
        source_excerpt=cov.source_excerpt,
        coverage_notes=cov.coverage_notes,
        status=cov.status,
        days_remaining=remaining,
        computed_status=computed,
        created_at=cov.created_at,
        updated_at=cov.updated_at,
    )


def serialize_item(item: Item, today: date) -> ItemOut:
    return ItemOut(
        id=item.id,
        name=item.name,
        brand=item.brand,
        merchant=item.merchant,
        category=item.category,
        purchase_date=item.purchase_date,
        date_basis=item.date_basis,
        return_deadline_date=item.return_deadline_date,
        return_policy_type=item.return_policy_type,
        return_policy_source=item.return_policy_source,
        return_status=item.return_status,
        return_instructions=item.return_instructions,
        price_paise=item.price_paise,
        currency=item.currency,
        serial_number=item.serial_number,
        invoice_number=item.invoice_number,
        order_id=item.order_id,
        notes=item.notes,
        document_id=item.document_id,
        archived_at=item.archived_at,
        coverages=[serialize_coverage(c, today) for c in item.coverages],
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def _record_audit(
    db: Session,
    user_id: uuid.UUID,
    entity_type: str,
    entity_id: uuid.UUID,
    action: str,
    changed_fields: dict | None = None,
) -> None:
    db.add(
        AuditLog(
            user_id=user_id,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            changed_fields=changed_fields,
        )
    )


def get_owned_item(db: Session, user: User, item_id: uuid.UUID, *, include_archived: bool = True) -> Item:
    stmt = select(Item).options(selectinload(Item.coverages)).where(Item.id == item_id, Item.user_id == user.id)
    if not include_archived:
        stmt = stmt.where(Item.archived_at.is_(None))
    item = db.scalar(stmt)
    if item is None:
        raise AppError("NOT_FOUND", "Purchase not found.", status.HTTP_404_NOT_FOUND)
    return item


def list_items(
    db: Session,
    user: User,
    *,
    q: str | None = None,
    category: str | None = None,
    include_archived: bool = False,
    page: int = 1,
    page_size: int = 20,
) -> PaginatedItems:
    filters = [Item.user_id == user.id]
    if not include_archived:
        filters.append(Item.archived_at.is_(None))
    if category:
        filters.append(Item.category == category)
    if q and q.strip():
        like = f"%{q.strip()}%"
        filters.append(
            or_(
                Item.name.ilike(like),
                Item.brand.ilike(like),
                Item.merchant.ilike(like),
                Item.invoice_number.ilike(like),
                Item.serial_number.ilike(like),
            )
        )

    total = db.scalar(select(func.count(Item.id)).where(*filters)) or 0
    rows = db.scalars(
        select(Item)
        .options(selectinload(Item.coverages))
        .where(*filters)
        .order_by(Item.purchase_date.desc(), Item.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    today = local_today(user.timezone)
    return PaginatedItems(
        data=[serialize_item(item, today) for item in rows],
        page=page,
        page_size=page_size,
        total=total,
        total_pages=max(1, math.ceil(total / page_size)) if total else 1,
    )


def _payload_hash(payload: ItemCreate) -> str:
    canonical = json.dumps(payload.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def create_item_with_coverages(
    db: Session,
    user: User,
    payload: ItemCreate,
    *,
    idempotency_key: str | None = None,
) -> Item:
    req_hash = _payload_hash(payload)
    if idempotency_key:
        existing_key = db.scalar(
            select(IdempotencyKey).where(
                IdempotencyKey.user_id == user.id,
                IdempotencyKey.scope == "create_item",
                IdempotencyKey.key == idempotency_key,
            )
        )
        if existing_key is not None:
            if existing_key.request_hash != req_hash:
                raise AppError(
                    "IDEMPOTENCY_KEY_REUSED",
                    "Idempotency key was already used with a different purchase payload.",
                    status.HTTP_422_UNPROCESSABLE_CONTENT,
                )
            if existing_key.resource_id is not None:
                return get_owned_item(db, user, existing_key.resource_id)

    doc: Document | None = None
    if payload.document_id is not None:
        doc = db.scalar(
            select(Document).where(Document.id == payload.document_id, Document.user_id == user.id)
        )
        if doc is None:
            raise AppError("NOT_FOUND", "Linked document not found.", status.HTTP_404_NOT_FOUND)

    return_deadline = payload.return_deadline_date
    if return_deadline is None and payload.return_window_days is not None:
        return_deadline = calculate_return_deadline(payload.purchase_date, payload.return_window_days)

    item = Item(
        user_id=user.id,
        name=payload.name.strip(),
        brand=payload.brand.strip() if payload.brand else None,
        merchant=payload.merchant.strip() if payload.merchant else None,
        category=payload.category.strip() if payload.category else None,
        purchase_date=payload.purchase_date,
        date_basis=payload.date_basis,
        return_deadline_date=return_deadline,
        return_policy_type=payload.return_policy_type,
        return_policy_source=payload.return_policy_source,
        price_paise=payload.price_paise,
        currency=payload.currency,
        serial_number=payload.serial_number.strip() if payload.serial_number else None,
        invoice_number=payload.invoice_number.strip() if payload.invoice_number else None,
        notes=payload.notes,
        document_id=doc.id if doc else None,
    )
    db.add(item)
    db.flush()

    for cov in payload.coverages:
        expires_on = compute_coverage_expiry(
            cov.coverage_start_date, cov.duration_months, cov.expires_on
        )
        db.add(
            WarrantyCoverage(
                item_id=item.id,
                part_name=cov.part_name.strip(),
                coverage_start_date=cov.coverage_start_date,
                duration_months=cov.duration_months,
                expires_on=expires_on,
                source_type=cov.source_type,
                source_excerpt=cov.source_excerpt,
                coverage_notes=cov.coverage_notes,
                status=cov.status,
            )
        )

    if doc is not None:
        doc.item_id = item.id
        doc.processing_status = "completed"

    if idempotency_key:
        db.add(
            IdempotencyKey(
                user_id=user.id,
                scope="create_item",
                key=idempotency_key,
                request_hash=req_hash,
                resource_id=item.id,
            )
        )

    _record_audit(db, user.id, "item", item.id, "created", {"name": item.name, "coverages": len(payload.coverages)})
    db.commit()
    cache.delete_prefix(f"dash:{user.id}:")
    return get_owned_item(db, user, item.id)


def update_item(db: Session, user: User, item_id: uuid.UUID, payload: ItemUpdate) -> Item:
    item = get_owned_item(db, user, item_id)
    changes: dict[str, object] = {}
    data = payload.model_dump(exclude_unset=True)
    archived = data.pop("archived", None)
    for key, value in data.items():
        if isinstance(value, str):
            value = value.strip() or None if key != "name" else value.strip()
        if getattr(item, key) != value:
            setattr(item, key, value)
            changes[key] = str(value) if isinstance(value, date) else value
    if archived is not None:
        item.archived_at = utcnow() if archived else None
        changes["archived"] = archived

    if item.return_deadline_date and item.return_deadline_date < item.purchase_date:
        raise AppError(
            "VALIDATION_ERROR",
            "Return deadline cannot be earlier than the purchase date.",
            status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if changes:
        _record_audit(db, user.id, "item", item.id, "updated", changes)
    db.commit()
    cache.delete_prefix(f"dash:{user.id}:")
    return get_owned_item(db, user, item.id)


def delete_item(db: Session, user: User, item_id: uuid.UUID) -> None:
    item = get_owned_item(db, user, item_id)
    _record_audit(db, user.id, "item", item.id, "deleted", {"name": item.name})
    db.delete(item)
    db.commit()
    cache.delete_prefix(f"dash:{user.id}:")


def add_coverage(db: Session, user: User, item_id: uuid.UUID, payload: CoverageCreate) -> WarrantyCoverage:
    item = get_owned_item(db, user, item_id)
    expires_on = compute_coverage_expiry(
        payload.coverage_start_date, payload.duration_months, payload.expires_on
    )
    cov = WarrantyCoverage(
        item_id=item.id,
        part_name=payload.part_name.strip(),
        coverage_start_date=payload.coverage_start_date,
        duration_months=payload.duration_months,
        expires_on=expires_on,
        source_type=payload.source_type,
        source_excerpt=payload.source_excerpt,
        coverage_notes=payload.coverage_notes,
        status=payload.status,
    )
    db.add(cov)
    db.flush()
    _record_audit(db, user.id, "warranty_coverage", cov.id, "created", {"part_name": cov.part_name})
    db.commit()
    cache.delete_prefix(f"dash:{user.id}:")
    db.refresh(cov)
    return cov


def get_owned_coverage(db: Session, user: User, coverage_id: uuid.UUID) -> WarrantyCoverage:
    cov = db.scalar(
        select(WarrantyCoverage)
        .join(Item, WarrantyCoverage.item_id == Item.id)
        .where(WarrantyCoverage.id == coverage_id, Item.user_id == user.id)
    )
    if cov is None:
        raise AppError("NOT_FOUND", "Warranty coverage not found.", status.HTTP_404_NOT_FOUND)
    return cov


def update_coverage(
    db: Session, user: User, coverage_id: uuid.UUID, payload: CoverageUpdate
) -> WarrantyCoverage:
    cov = get_owned_coverage(db, user, coverage_id)
    data = payload.model_dump(exclude_unset=True)
    changes: dict[str, object] = {}
    for key, value in data.items():
        if getattr(cov, key) != value:
            setattr(cov, key, value)
            changes[key] = str(value) if isinstance(value, date) else value
    if "expires_on" not in data and ("duration_months" in data or "coverage_start_date" in data):
        if cov.duration_months:
            cov.expires_on = add_calendar_months(cov.coverage_start_date, cov.duration_months)
    if cov.expires_on < cov.coverage_start_date:
        raise AppError(
            "VALIDATION_ERROR",
            "Warranty expiry date cannot be earlier than coverage start date.",
            status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    if changes:
        _record_audit(db, user.id, "warranty_coverage", cov.id, "updated", changes)
    db.commit()
    cache.delete_prefix(f"dash:{user.id}:")
    db.refresh(cov)
    return cov


def delete_coverage(db: Session, user: User, coverage_id: uuid.UUID) -> None:
    cov = get_owned_coverage(db, user, coverage_id)
    _record_audit(db, user.id, "warranty_coverage", cov.id, "deleted", {"part_name": cov.part_name})
    db.delete(cov)
    db.commit()
    cache.delete_prefix(f"dash:{user.id}:")
