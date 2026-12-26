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


def test_scanned_pdf_uses_vision_ocr_and_extracts_fields(client: TestClient, monkeypatch) -> None:
    import io

    from PIL import Image

    from app.services import invoice_pipeline

    img = Image.new("RGB", (400, 300), "white")
    buf = io.BytesIO()
    img.save(buf, format="PDF")
    scanned_pdf = buf.getvalue()

    test_settings = get_settings().model_copy(
        update={
            "llm_provider": "groq",
            "llm_api_key": "test-key",
            "llm_model": "openai/gpt-oss-120b",
            "llm_vision_model": "qwen/qwen3.8-27b",
            "llm_base_url": "https://api.groq.com/openai/v1",
        }
    )
    monkeypatch.setattr(invoice_pipeline, "_has_local_ocr", lambda _s: False)

    seen_models: list[str] = []

    class FakeResp:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {
                "choices": [
                    {
                        "message": {
                            "content": (
                                "Sold By: ScanMart\n"
                                "Invoice No: SCN-2026-101\n"
                                "Invoice Date: 2026-12-20\n"
                                "Product: Wireless Mouse\n"
                                "Grand Total: INR 4,500.00"
                            )
                        }
                    }
                ]
            }

    class FakeClient:
        def __init__(self, **_kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_a) -> None:
            return None

        def post(self, _url: str, headers: dict, json: dict) -> FakeResp:
            assert headers["Authorization"] == "Bearer test-key"
            seen_models.append(json["model"])
            assert json["messages"][1]["content"][1]["type"] == "image_url"
            return FakeResp()

    monkeypatch.setattr(invoice_pipeline.httpx, "Client", FakeClient)

    pages = invoice_pipeline.extract_pages_from_bytes(
        scanned_pdf, "application/pdf", test_settings
    )
    assert seen_models == ["qwen/qwen3.8-27b"]
    assert "SCN-2026-101" in str(pages[0]["text"])

    ext = HeuristicInvoiceExtractor().extract(pages)
    assert ext.invoice_number.value == "SCN-2026-101"
    assert ext.total_amount.value == "4500.00"


def test_scanned_pdf_without_ocr_returns_friendly_error(monkeypatch) -> None:
    import io

    from PIL import Image

    from app.services import invoice_pipeline

    img = Image.new("RGB", (300, 200), "white")
    buf = io.BytesIO()
    img.save(buf, format="PDF")

    no_ocr_settings = get_settings().model_copy(
        update={
            "llm_vision_model": "",
            "groq_vision_model": "",
        }
    )
    monkeypatch.setattr(invoice_pipeline, "_has_local_ocr", lambda _s: False)

    try:
        invoice_pipeline.extract_pages_from_bytes(
            buf.getvalue(), "application/pdf", no_ocr_settings
        )
    except RuntimeError as exc:
        msg = str(exc)
        assert "tesseract" not in msg.lower()
        assert "scanned pdf" in msg.lower()
    else:
        raise AssertionError("Expected RuntimeError for scanned PDF when OCR is disabled")
