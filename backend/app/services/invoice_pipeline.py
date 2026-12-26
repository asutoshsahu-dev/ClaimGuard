import hashlib
import io
import logging
import os
import re
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

from fastapi import status
from PIL import Image, ImageOps
from pypdf import PdfReader
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.errors import AppError
from app.integrations.embeddings import get_embedding_provider
from app.integrations.llm import get_invoice_extractor
from app.integrations.storage import get_storage_backend
from app.models import Document, DocumentChunk, DocumentExtraction, User, utcnow

logger = logging.getLogger("claimguard.pipeline")

ALLOWED_SIGNATURES: dict[str, tuple[str, str]] = {
    "pdf": ("application/pdf", ".pdf"),
    "jpeg": ("image/jpeg", ".jpg"),
    "png": ("image/png", ".png"),
    "webp": ("image/webp", ".webp"),
}


def detect_file_type(data: bytes) -> tuple[str, str]:
    """Inspects magic bytes rather than trusting client Content-Type or extension."""
    if data.startswith(b"%PDF-"):
        return ALLOWED_SIGNATURES["pdf"]
    if data.startswith(b"\xff\xd8\xff"):
        return ALLOWED_SIGNATURES["jpeg"]
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ALLOWED_SIGNATURES["png"]
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ALLOWED_SIGNATURES["webp"]
    raise AppError(
        "UNSUPPORTED_FILE_TYPE",
        "Only valid PDF, JPG, PNG, and WEBP invoice files are accepted.",
        status.HTTP_400_BAD_REQUEST,
    )


def sanitize_filename(filename: str | None) -> str:
    base = Path(filename or "invoice").name
    cleaned = re.sub(r"[^A-Za-z0-9._\- ]+", "_", base).strip(" ._")
    return (cleaned or "invoice")[:200]


def _is_windows_ocr_available() -> bool:
    return os.name == "nt" and shutil.which("powershell") is not None


def is_ocr_available(settings: Settings) -> bool:
    if settings.tesseract_cmd and Path(settings.tesseract_cmd).exists():
        return True
    if shutil.which("tesseract") is not None:
        return True
    return _is_windows_ocr_available()


def _preprocess_for_ocr(img: Image.Image) -> Image.Image:
    gray = ImageOps.exif_transpose(img).convert("L")
    return ImageOps.autocontrast(gray)


def _run_windows_ocr(png_bytes: bytes) -> str:
    """Offline Windows built-in OCR fallback when Tesseract is not installed."""
    script = (
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; "
        "$ErrorActionPreference = 'Stop'; "
        "Add-Type -AssemblyName System.Runtime.WindowsRuntime; "
        "$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { "
        "$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and "
        "$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]; "
        "function Await($op, $t) { "
        "$task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); "
        "$task.Wait(); $task.Result }; "
        "[Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null; "
        "[Windows.Storage.Streams.DataWriter, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null; "
        "[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null; "
        "[Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null; "
        "[Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime] | Out-Null; "
        "$bytes = [System.IO.File]::ReadAllBytes($env:CG_OCR_PATH); "
        "$stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream; "
        "$writer = New-Object Windows.Storage.Streams.DataWriter($stream); "
        "$writer.WriteBytes($bytes); "
        "$null = Await ($writer.StoreAsync()) ([UInt32]); "
        "$null = $writer.DetachStream(); "
        "$stream.Seek(0); "
        "$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder]); "
        "$bmp = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap]); "
        "$bgra = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert("
        "$bmp, [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, "
        "[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied); "
        "$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages(); "
        "if ($null -eq $engine) { "
        "$lang = New-Object Windows.Globalization.Language('en-US'); "
        "$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang) }; "
        "$result = Await ($engine.RecognizeAsync($bgra)) ([Windows.Media.Ocr.OcrResult]); "
        "foreach ($line in $result.Lines) { Write-Output $line.Text }"
    )
    tmp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
            tmp.write(png_bytes)
            tmp_path = tmp.name
        env = os.environ.copy()
        env["CG_OCR_PATH"] = tmp_path
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(
                "Could not read text from this image. Upload a text-based PDF, paste the text, or enter details manually."
            )
        return (proc.stdout or "").strip()
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


def _run_ocr_on_image_bytes(data: bytes, settings: Settings) -> str:
    has_tesseract = bool(
        (settings.tesseract_cmd and Path(settings.tesseract_cmd).exists())
        or shutil.which("tesseract") is not None
    )
    with Image.open(io.BytesIO(data)) as raw_img:
        processed = _preprocess_for_ocr(raw_img)
        if has_tesseract:
            import pytesseract

            if settings.tesseract_cmd:
                pytesseract.pytesseract.tesseract_cmd = settings.tesseract_cmd
            text = str(pytesseract.image_to_string(processed)).strip()
        elif _is_windows_ocr_available():
            buf = io.BytesIO()
            processed.save(buf, format="PNG")
            text = _run_windows_ocr(buf.getvalue())
        else:
            raise RuntimeError(
                "Image text reading isn't available right now. Upload a text-based PDF, paste the text, or enter details manually."
            )
    if not text:
        raise RuntimeError(
            "No readable text found in this image. Upload a clearer photo, paste the text, or enter details manually."
        )
    return text


def extract_pages_from_bytes(data: bytes, mime_type: str, settings: Settings) -> list[dict[str, object]]:
    if mime_type == "application/pdf":
        reader = PdfReader(io.BytesIO(data))
        pages: list[dict[str, object]] = []
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            pages.append({"page_number": idx, "text": normalize_text(text)})
        if not any(p["text"] for p in pages):
            raise RuntimeError(
                "This PDF appears to be scanned with no selectable text layer. Install Tesseract OCR or paste the invoice text."
            )
        return pages

    if mime_type == "text/plain":
        return [{"page_number": 1, "text": normalize_text(data.decode("utf-8", errors="replace"))}]

    ocr_text = _run_ocr_on_image_bytes(data, settings)
    return [{"page_number": 1, "text": normalize_text(ocr_text)}]


def normalize_text(text: str) -> str:
    lines = [" ".join(line.split()) for line in text.replace("\r\n", "\n").splitlines()]
    return "\n".join(line for line in lines if line)


def chunk_pages(pages: list[dict[str, object]], target_words: int = 320, overlap_words: int = 45) -> list[dict[str, object]]:
    chunks: list[dict[str, object]] = []
    chunk_index = 0
    for page in pages:
        page_no = int(page.get("page_number", 1))
        text = str(page.get("text", "")).strip()
        if not text:
            continue
        words = text.split()
        if len(words) <= target_words:
            chunks.append(
                {
                    "chunk_index": chunk_index,
                    "page_number": page_no,
                    "content": text,
                }
            )
            chunk_index += 1
            continue
        start = 0
        step = max(1, target_words - overlap_words)
        while start < len(words):
            end = min(len(words), start + target_words)
            chunks.append(
                {
                    "chunk_index": chunk_index,
                    "page_number": page_no,
                    "content": " ".join(words[start:end]),
                }
            )
            chunk_index += 1
            if end == len(words):
                break
            start += step
    return chunks


def split_stored_pages(extracted_text: str) -> list[dict[str, object]]:
    parts = re.split(r"(?m)^--- Page (\d+) ---\n?", extracted_text)
    if len(parts) <= 1:
        return [{"page_number": 1, "text": extracted_text.strip()}]
    pages: list[dict[str, object]] = []
    for i in range(1, len(parts), 2):
        page_no = int(parts[i])
        body = parts[i + 1].strip() if i + 1 < len(parts) else ""
        if body:
            pages.append({"page_number": page_no, "text": body})
    return pages or [{"page_number": 1, "text": extracted_text.strip()}]


def serialize_pages(pages: list[dict[str, object]]) -> str:
    return "\n\n".join(f"--- Page {p['page_number']} ---\n{p['text']}" for p in pages if p.get("text"))


def ingest_uploaded_document(
    db: Session,
    user: User,
    settings: Settings,
    *,
    filename: str | None,
    data: bytes,
) -> tuple[Document, bool]:
    if not data:
        raise AppError("EMPTY_FILE", "Uploaded file is empty.", status.HTTP_400_BAD_REQUEST)
    if len(data) > settings.max_upload_bytes:
        raise AppError(
            "FILE_TOO_LARGE",
            f"File exceeds the {settings.max_upload_mb} MB upload limit.",
            status.HTTP_413_CONTENT_TOO_LARGE,
        )

    mime_type, ext = detect_file_type(data)
    sha256 = hashlib.sha256(data).hexdigest()
    existing = db.scalar(
        select(Document).where(Document.user_id == user.id, Document.sha256 == sha256)
    )
    if existing is not None:
        return existing, True

    storage = get_storage_backend(settings)
    storage_key = storage.save(user.id, ext, data)
    doc = Document(
        user_id=user.id,
        original_filename=sanitize_filename(filename),
        storage_key=storage_key,
        mime_type=mime_type,
        file_size_bytes=len(data),
        sha256=sha256,
        processing_status="uploaded",
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc, False


def ingest_pasted_text_document(
    db: Session,
    user: User,
    settings: Settings,
    *,
    filename: str,
    text: str,
) -> tuple[Document, bool]:
    raw = normalize_text(text).encode("utf-8")
    if not raw:
        raise AppError("EMPTY_TEXT", "Pasted order text is empty.", status.HTTP_400_BAD_REQUEST)
    sha256 = hashlib.sha256(raw).hexdigest()
    existing = db.scalar(
        select(Document).where(Document.user_id == user.id, Document.sha256 == sha256)
    )
    if existing is not None:
        return existing, True

    storage = get_storage_backend(settings)
    storage_key = storage.save(user.id, ".txt", raw)
    doc = Document(
        user_id=user.id,
        original_filename=sanitize_filename(filename),
        storage_key=storage_key,
        mime_type="text/plain",
        file_size_bytes=len(raw),
        sha256=sha256,
        processing_status="uploaded",
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc, False


def process_document(
    db: Session,
    user: User,
    doc: Document,
    settings: Settings,
) -> tuple[Document, DocumentExtraction | None]:
    if doc.user_id != user.id:
        raise AppError("NOT_FOUND", "Document not found.", status.HTTP_404_NOT_FOUND)

    doc.processing_status = "processing"
    doc.processing_error = None
    db.commit()

    storage = get_storage_backend(settings)
    try:
        raw = storage.read(doc.storage_key)
        pages = extract_pages_from_bytes(raw, doc.mime_type, settings)
        serialized = serialize_pages(pages)
        doc.extracted_text = serialized

        # Rebuild page-aware chunks atomically inside the transaction
        db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == doc.id))
        chunks = chunk_pages(pages)
        embedder = get_embedding_provider(settings)
        vectors: list[list[float]] = []
        if embedder.enabled and chunks:
            try:
                vectors = embedder.embed_texts([str(c["content"]) for c in chunks])
            except Exception as exc:
                # Non-fatal: retain keyword search fallback when embedding API fails
                logger.warning(
                    "Embedding generation failed; retaining keyword fallback: %s",
                    type(exc).__name__,
                )
                vectors = []

        for idx, ch in enumerate(chunks):
            vec = vectors[idx] if idx < len(vectors) else None
            db.add(
                DocumentChunk(
                    document_id=doc.id,
                    user_id=user.id,
                    page_number=int(ch["page_number"]),
                    chunk_index=int(ch["chunk_index"]),
                    content=str(ch["content"]),
                    embedding=vec,
                    chunk_metadata={
                        "document_name": doc.original_filename,
                        "mime_type": doc.mime_type,
                    },
                )
            )

        extractor = get_invoice_extractor(settings)
        extraction_result = extractor.extract(pages)
        from app.services.ai.document_classifier import classify_document

        doc_type, conf, cls_source, _reason = classify_document(
            settings,
            filename=doc.original_filename,
            text=serialized,
        )
        doc.document_type = doc_type
        doc.classification_confidence = conf
        doc.classification_source = cls_source
        extraction = DocumentExtraction(
            document_id=doc.id,
            schema_version="v1",
            extraction_json=extraction_result.model_dump(mode="json"),
            model_provider=extractor.provider_name,
            model_name=extractor.model_name,
        )
        db.add(extraction)
        doc.processing_status = "needs_review"
        doc.processed_at = utcnow()
        db.commit()
        db.refresh(doc)
        db.refresh(extraction)
        return doc, extraction
    except Exception as exc:
        doc.processing_status = "failed"
        doc.processing_error = str(exc)[:500]
        doc.processed_at = utcnow()
        db.commit()
        db.refresh(doc)
        return doc, None


def get_owned_document(db: Session, user: User, document_id: uuid.UUID) -> Document:
    doc = db.scalar(select(Document).where(Document.id == document_id, Document.user_id == user.id))
    if doc is None:
        raise AppError("NOT_FOUND", "Document not found.", status.HTTP_404_NOT_FOUND)
    return doc


def delete_document(db: Session, user: User, document_id: uuid.UUID, settings: Settings) -> None:
    doc = get_owned_document(db, user, document_id)
    storage_key = doc.storage_key
    # Cascades delete document_chunks (with embeddings) and document_extractions
    db.delete(doc)
    db.commit()
    try:
        get_storage_backend(settings).delete(storage_key)
    except Exception as exc:
        logger.warning("Failed to delete stored file key=%s: %s", storage_key, type(exc).__name__)
