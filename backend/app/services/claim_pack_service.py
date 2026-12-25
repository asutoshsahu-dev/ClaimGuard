import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Document, User
from app.schemas import ClaimPackCoverage, ClaimPackOut
from app.services.date_service import days_remaining, format_inr, local_today
from app.services.purchase_service import get_owned_item


def build_claim_pack(
    db: Session,
    user: User,
    item_id: uuid.UUID,
    *,
    coverage_id: uuid.UUID | None = None,
) -> ClaimPackOut:
    item = get_owned_item(db, user, item_id)
    today = local_today(user.timezone)

    doc_name: str | None = None
    if item.document_id:
        doc = db.scalar(
            select(Document).where(Document.id == item.document_id, Document.user_id == user.id)
        )
        doc_name = doc.original_filename if doc else None

    pack_coverages = [
        ClaimPackCoverage(
            coverage_id=cov.id,
            part_name=cov.part_name,
            coverage_start_date=cov.coverage_start_date,
            expires_on=cov.expires_on,
            days_remaining=days_remaining(cov.expires_on, today),
            status=cov.status,
            source_type=cov.source_type,
            source_excerpt=cov.source_excerpt,
        )
        for cov in item.coverages
    ]

    selected = None
    if coverage_id is not None:
        selected = next((c for c in pack_coverages if c.coverage_id == coverage_id), None)
    elif pack_coverages:
        selected = next((c for c in pack_coverages if c.days_remaining >= 0 and c.status not in {"void", "claimed"}), pack_coverages[0])

    missing: list[str] = ["defect description", "issue start date", "photos or videos if applicable"]
    if not item.invoice_number:
        missing.append("invoice number")
    if not item.serial_number:
        missing.append("serial number / IMEI")
    if not item.merchant:
        missing.append("merchant name")

    subject_ref = f" — Invoice {item.invoice_number}" if item.invoice_number else ""
    part_suffix = f" ({selected.part_name})" if selected else ""
    subject_line = f"Warranty support request: {item.name}{part_suffix}{subject_ref}"

    date_label = (
        "Purchase date"
        if item.date_basis == "purchase_date"
        else f"Purchase date ({item.date_basis.replace('_', ' ')})"
    )
    lines = [
        "Hello Support Team,",
        "",
        f"I am writing to request warranty assistance for my {item.name}.",
        "",
        "Purchase details on file:",
        f"- Product: {item.name}" + (f" ({item.brand})" if item.brand else ""),
        f"- Merchant: {item.merchant or '[merchant name]'}",
        f"- {date_label}: {item.purchase_date.isoformat()}",
        f"- Invoice / order number: {item.invoice_number or '[invoice or order number]'}",
        f"- Serial number / IMEI: {item.serial_number or '[serial number or IMEI]'}",
        f"- Amount paid: {format_inr(item.price_paise, item.currency)}",
    ]

    if selected:
        status_note = (
            f"{selected.days_remaining} day(s) remaining per recorded date"
            if selected.days_remaining >= 0
            else f"expired {abs(selected.days_remaining)} day(s) ago per recorded date"
        )
        lines.extend(
            [
                "",
                "Recorded coverage reference:",
                f"- Component: {selected.part_name}",
                f"- Coverage period: {selected.coverage_start_date.isoformat()} to {selected.expires_on.isoformat()} ({status_note})",
                f"- Record source: {selected.source_type.replace('_', ' ')}",
            ]
        )
        if selected.source_excerpt:
            lines.append(f"- Source note: {selected.source_excerpt}")

    if doc_name:
        lines.append(f"- Supporting file available to attach: {doc_name}")

    lines.extend(
        [
            "",
            "Issue summary:",
            "- What happened: [describe the defect]",
            "- When it started: [date issue started]",
            "- Troubleshooting already tried: [steps tried, if any]",
            "",
            "Please let me know the next steps and required documentation.",
            "",
            "Regards,",
            f"{user.name}",
            "[your phone number]",
        ]
    )

    return ClaimPackOut(
        item_id=item.id,
        product_name=item.name,
        brand=item.brand,
        merchant=item.merchant,
        purchase_date=item.purchase_date,
        date_basis=item.date_basis,
        invoice_number=item.invoice_number,
        serial_number=item.serial_number,
        price_paise=item.price_paise,
        currency=item.currency,
        source_document_name=doc_name,
        coverages=pack_coverages,
        selected_coverage_id=selected.coverage_id if selected else None,
        subject_line=subject_line,
        email_draft="\n".join(lines),
        missing_fields=missing,
        disclaimer="This draft uses only confirmed records saved in ClaimGuard. Review all dates, attachments, and manufacturer terms before sending; ClaimGuard does not determine claim eligibility.",
    )
