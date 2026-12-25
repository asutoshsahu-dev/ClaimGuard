from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import get_settings
from app.integrations.llm import HeuristicInvoiceExtractor, OpenAIInvoiceExtractor
from app.schemas import InvoiceExtraction
from tests.conftest import make_minimal_pdf, make_png_bytes, register_and_headers


def test_parse_pdf_text_and_no_auto_create(client: TestClient) -> None:
    headers = register_and_headers(client, "invoice@example.com")
    pdf = make_minimal_pdf(
        [
            [
                "Sold By: Zenith Gadgets",
                "Invoice No: ZG-5541",
                "Invoice Date: 2026-09-12",
                "Product: Mechanical Keyboard K2",
                "Brand: Keychron",
                "Serial No: KC998877",
                "Grand Total: INR 8,499.00",
                "Return policy: 7-day replacement",
            ]
        ]
    )
    resp = client.post(
        "/api/v1/parse-invoice",
        headers=headers,
        files={"file": ("keyboard.pdf", pdf, "application/pdf")},
    )
    assert resp.status_code == 200, resp.text
    ext = resp.json()["extraction"]["extraction"]
    assert ext["invoice_number"]["value"] == "ZG-5541"
    assert ext["total_amount"]["value"] == "8499.00"
    assert ext["serial_number"]["value"] == "KC998877"
    assert ext["invoice_number"]["evidence"] is not None
    assert ext["invoice_number"]["page_number"] == 1
    assert ext["warranty_text"]["value"] is None  # missing stays null

    # Crucial rule: parsing must NOT auto-create a purchase
    assert client.get("/api/v1/items", headers=headers).json()["total"] == 0

    # User confirms & edits before saving
    doc_id = resp.json()["document"]["id"]
    confirm = client.post(
        f"/api/v1/documents/{doc_id}/confirm-extraction",
        headers=headers,
        json={
            "name": "Keychron K2 Mechanical Keyboard",
            "brand": "Keychron",
            "merchant": "Zenith Gadgets",
            "purchase_date": "2026-09-12",
            "price_paise": 849900,
            "invoice_number": "ZG-5541",
            "serial_number": "KC998877",
        },
    )
    assert confirm.status_code == 201
    assert client.get("/api/v1/items", headers=headers).json()["total"] == 1


def test_parse_text_and_image_ocr_failure_is_graceful(client: TestClient) -> None:
    headers = register_and_headers(client, "ocr@example.com")
    # Image OCR degrades gracefully if Tesseract is unavailable instead of crashing 500
    resp = client.post(
        "/api/v1/parse-invoice",
        headers=headers,
        files={"file": ("receipt.png", make_png_bytes(), "image/png")},
    )
    assert resp.status_code == 200
    assert resp.json()["document"]["processing_status"] in {"failed", "needs_review"}

    txt = client.post(
        "/api/v1/parse-invoice-text",
        headers=headers,
        json={"filename": "order.txt", "text": "Order ID: ORD-7712\nGrand Total: Rs. 1,299"},
    )
    assert txt.status_code == 200
    ext = txt.json()["extraction"]["extraction"]
    assert ext["invoice_number"]["value"] == "ORD-7712"
    assert ext["serial_number"]["value"] is None


def test_malformed_llm_json_rejected_and_heuristic_keeps_nulls(monkeypatch) -> None:
    settings = get_settings().model_copy(
        update={"llm_provider": "openai", "llm_api_key": "sk-test", "llm_model": "gpt-test"}
    )
    extractor = OpenAIInvoiceExtractor(settings)
    monkeypatch.setattr(extractor, "_call_chat", lambda _s, _u: '{"bad": "schema"}')
    try:
        extractor.extract([{"page_number": 1, "text": "hello"}])
    except ValidationError:
        pass
    else:
        raise AssertionError("Expected ValidationError for malformed LLM JSON")

    # Missing fields remain null in heuristic fallback
    res = HeuristicInvoiceExtractor().extract([{"page_number": 1, "text": "Thank you for shopping."}])
    assert isinstance(res, InvoiceExtraction)
    assert res.warranty_text.value is None
    assert res.return_policy_text.value is None
    assert res.serial_number.value is None
