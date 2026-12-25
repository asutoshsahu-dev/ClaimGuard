"""Explicit, idempotent demo seed script with relative dates (never run on prod startup).

Usage:
  cd backend
  python scripts/seed_demo.py
  python scripts/seed_demo.py --reset
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select

from app.config import get_settings
from app.database import get_session_factory
from app.integrations.storage import get_storage_backend
from app.models import Document, Item, Subscription, User, WarrantyCoverage
from app.services.auth_service import hash_password
from app.services.date_service import local_today
from app.services.invoice_pipeline import (
    ingest_pasted_text_document,
    ingest_uploaded_document,
    process_document,
)
from app.services.reminder_service import scan_and_queue_reminders


def _escape_pdf_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_minimal_pdf(pages_lines: list[list[str]]) -> bytes:
    """Builds a real multi-page selectable-text PDF with zero extra dependencies."""
    objects: list[bytes] = []
    # 1: Catalog, 2: Pages, 3: Font
    objects.append(b"")  # placeholder 1
    objects.append(b"")  # placeholder 2
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    page_obj_ids: list[int] = []
    for lines in pages_lines:
        content_parts = ["BT", "/F1 11 Tf", "50 760 Td", "15 TL"]
        for line in lines:
            content_parts.append(f"({_escape_pdf_text(line)}) Tj T*")
        content_parts.append("ET")
        stream = "\n".join(content_parts).encode("latin-1", errors="replace")

        content_id = len(objects) + 1
        objects.append(
            f"<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"\nendstream"
        )
        page_id = len(objects) + 1
        page_obj_ids.append(page_id)
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {content_id} 0 R >>".encode("ascii")
        )

    kids = " ".join(f"{pid} 0 R" for pid in page_obj_ids)
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_obj_ids)} >>".encode("ascii")

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for idx, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out.extend(f"{idx} 0 obj\n".encode("ascii"))
        out.extend(obj)
        out.extend(b"\nendobj\n")

    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(out)


def seed_demo(reset: bool = False) -> None:
    settings = get_settings()
    session_factory = get_session_factory()
    storage = get_storage_backend(settings)

    with session_factory() as db:
        email = settings.demo_user_email.lower()
        existing = db.scalar(select(User).where(User.email == email))
        if existing is not None:
            if not existing.is_demo:
                raise RuntimeError("Configured DEMO_USER_EMAIL belongs to a non-demo user.")
            if not reset:
                print("Demo account already exists. Pass --reset to recreate synthetic demo data.")
                return
            keys = db.scalars(
                select(Document.storage_key).where(Document.user_id == existing.id)
            ).all()
            db.delete(existing)
            db.commit()
            for key in keys:
                try:
                    storage.delete(key)
                except Exception:
                    pass

        demo_user = User(
            name="Aarav Mehta (Demo)",
            email=email,
            password_hash=hash_password(settings.demo_user_password),
            timezone=settings.default_timezone,
            email_notifications_enabled=False,
            is_demo=True,
        )
        db.add(demo_user)
        db.commit()
        db.refresh(demo_user)

        today = local_today(demo_user.timezone)
        now = datetime.now(UTC)
        laptop_date = today - timedelta(days=355)
        shoes_date = today - timedelta(days=6)
        headphones_date = today - timedelta(days=110)

        laptop_pdf = build_minimal_pdf(
            [
                [
                    "SAMPLE TAX INVOICE - FICTIONAL DEMO DATA",
                    "Sold By: Northstar Electronics Retail Pvt Ltd",
                    "Invoice No: NS-2026-8841",
                    f"Invoice Date: {laptop_date.isoformat()}",
                    "Product: ThinkPad E14 Gen 6 Laptop (16GB / 512GB)",
                    "Brand: Lenovo",
                    "Serial No: PF4SAMPLE9921",
                    "Grand Total: INR 78,490.00",
                    "Return Policy: 10-day replacement window for transit damage or dead-on-arrival units.",
                ],
                [
                    "COMPONENT WARRANTY TERMS (SAMPLE DEMO CLAUSE)",
                    "Main chassis and motherboard: 24 months limited carry-in warranty from invoice date.",
                    "Battery pack: 12 months limited warranty from invoice date (normal wear excluded).",
                    "External USB-C 65W charger: 6 months replacement warranty from invoice date.",
                    "Keep this invoice and serial number ready when filing a hardware service request.",
                ],
            ]
        )
        laptop_doc, _ = ingest_uploaded_document(
            db,
            demo_user,
            settings,
            filename="sample_thinkpad_invoice.pdf",
            data=laptop_pdf,
        )
        laptop_doc, _ = process_document(db, demo_user, laptop_doc, settings)

        headphones_text = (
            "SAMPLE ORDER CONFIRMATION - FICTIONAL DEMO DATA\n"
            "Merchant: AudioHub India\n"
            "Order ID: AH-904218\n"
            f"Invoice Date: {headphones_date.isoformat()}\n"
            "Product: WH-1000XM5 Wireless Headphones\n"
            "Brand: Sony\n"
            "Serial No: SNX-SAMPLE-4402\n"
            "Amount Paid: INR 26,990.00\n"
            "Warranty: 12 months manufacturer warranty covers internal electronics and headband.\n"
            "Replacement policy: 7-day replacement for defective items with original box.\n"
        )
        hp_doc, _ = ingest_pasted_text_document(
            db,
            demo_user,
            settings,
            filename="sample_headphones_order.txt",
            text=headphones_text,
        )
        hp_doc, _ = process_document(db, demo_user, hp_doc, settings)

        laptop = Item(
            user_id=demo_user.id,
            name="ThinkPad E14 Gen 6 (Sample)",
            brand="Lenovo",
            merchant="Northstar Electronics",
            category="Electronics",
            purchase_date=laptop_date,
            date_basis="purchase_date",
            return_deadline_date=laptop_date + timedelta(days=10),
            return_policy_type="replacement",
            return_policy_source="Invoice page 1: 10-day replacement window for transit damage.",
            price_paise=7_849_000,
            currency="INR",
            serial_number="PF4SAMPLE9921",
            invoice_number="NS-2026-8841",
            notes="Fictional demo laptop demonstrating independent component warranty timelines.",
            document_id=laptop_doc.id,
        )
        db.add(laptop)
        db.flush()
        laptop_doc.item_id = laptop.id
        laptop_doc.processing_status = "completed"

        db.add_all(
            [
                WarrantyCoverage(
                    item_id=laptop.id,
                    part_name="Main device & motherboard",
                    coverage_start_date=laptop_date,
                    duration_months=24,
                    expires_on=today + timedelta(days=375),
                    source_type="document",
                    source_excerpt="Invoice page 2: 24 months limited carry-in warranty from invoice date.",
                    status="active",
                ),
                WarrantyCoverage(
                    item_id=laptop.id,
                    part_name="Battery pack",
                    coverage_start_date=laptop_date,
                    duration_months=12,
                    expires_on=today + timedelta(days=10),
                    source_type="document",
                    source_excerpt="Invoice page 2: 12 months limited warranty from invoice date.",
                    status="active",
                ),
                WarrantyCoverage(
                    item_id=laptop.id,
                    part_name="USB-C 65W charger",
                    coverage_start_date=laptop_date,
                    duration_months=6,
                    expires_on=today - timedelta(days=12),
                    source_type="user_entered",
                    source_excerpt="Invoice page 2: 6 months replacement warranty from invoice date.",
                    status="expired",
                ),
            ]
        )

        shoes = Item(
            user_id=demo_user.id,
            name="Gel-Kayano 31 Running Shoes (Sample)",
            brand="ASICS",
            merchant="StrideKart",
            category="Footwear",
            purchase_date=shoes_date,
            date_basis="delivery_date",
            return_deadline_date=today + timedelta(days=1),
            return_policy_type="return",
            return_policy_source="Sample 7-day return window from delivery date.",
            price_paise=1_299_900,
            currency="INR",
            invoice_number="SK-2026-3109",
            notes="Fictional demo item showing a critical return deadline closing tomorrow.",
        )
        db.add(shoes)

        headphones = Item(
            user_id=demo_user.id,
            name="WH-1000XM5 Headphones (Sample)",
            brand="Sony",
            merchant="AudioHub India",
            category="Audio",
            purchase_date=headphones_date,
            date_basis="purchase_date",
            return_deadline_date=headphones_date + timedelta(days=7),
            return_policy_type="replacement",
            return_policy_source="Order confirmation: 7-day replacement for defective items.",
            price_paise=2_699_000,
            currency="INR",
            serial_number="SNX-SAMPLE-4402",
            invoice_number="AH-904218",
            notes="Fictional demo audio purchase linked to order confirmation text.",
            document_id=hp_doc.id,
        )
        db.add(headphones)
        db.flush()
        hp_doc.item_id = headphones.id
        hp_doc.processing_status = "completed"

        db.add(
            WarrantyCoverage(
                item_id=headphones.id,
                part_name="Headset electronics",
                coverage_start_date=headphones_date,
                duration_months=12,
                expires_on=today + timedelta(days=255),
                source_type="document",
                source_excerpt="12 months manufacturer warranty covers internal electronics.",
                status="active",
            )
        )

        db.add_all(
            [
                Subscription(
                    user_id=demo_user.id,
                    service_name="CineStream Plus 4K (Sample Trial)",
                    payment_method="UPI Autopay",
                    billing_cycle="trial",
                    start_date=today - timedelta(days=5),
                    trial_ends_at=now + timedelta(hours=36),
                    next_charge_at=now + timedelta(hours=36),
                    renewal_amount_paise=69900,
                    currency="INR",
                    cancel_url="https://example.com/demo-cancel-cinestream",
                    status="trial_active",
                    notes="Synthetic free trial charging inside 72 hours.",
                ),
                Subscription(
                    user_id=demo_user.id,
                    service_name="CloudVault 200 GB (Sample)",
                    payment_method="HDFC Credit Card",
                    billing_cycle="monthly",
                    start_date=today - timedelta(days=71),
                    next_charge_at=now + timedelta(days=19),
                    renewal_amount_paise=19900,
                    currency="INR",
                    cancel_url="https://example.com/demo-manage-cloudvault",
                    status="paid_active",
                    notes="Synthetic monthly cloud backup plan.",
                ),
                Subscription(
                    user_id=demo_user.id,
                    service_name="DesignKit Pro (Sample)",
                    payment_method="UPI Autopay",
                    billing_cycle="trial",
                    start_date=today - timedelta(days=14),
                    trial_ends_at=now + timedelta(hours=18),
                    next_charge_at=now + timedelta(hours=18),
                    renewal_amount_paise=149900,
                    currency="INR",
                    status="cancelled",
                    notes="Cancelled trial; excluded from upcoming reminders.",
                ),
            ]
        )

        db.commit()
        scanned, created, _queued = scan_and_queue_reminders(db, now=now)
        print(
            f"Seeded demo user '{email}' (scanned={scanned}, notifications_created={created})."
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed synthetic ClaimGuard demo data.")
    parser.add_argument("--reset", action="store_true", help="Delete and recreate demo user data.")
    args = parser.parse_args()
    seed_demo(reset=args.reset)
