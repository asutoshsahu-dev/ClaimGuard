import re
import uuid
from typing import Literal

from sqlalchemy import or_, select, text
from sqlalchemy.orm import Session

from app.config import Settings
from app.integrations.embeddings import get_embedding_provider
from app.integrations.llm import (
    _SAFE_INJECTION_REFUSAL,
    detect_prompt_injection,
    get_rag_answerer,
    is_off_topic_question,
)
from app.models import Document, DocumentChunk, Item, User
from app.schemas import AskResponse, Citation, SearchHit, SearchResponse

_STOP_WORDS = {
    "a", "an", "and", "any", "all", "are", "as", "at", "be", "been", "being", "by",
    "can", "check", "could", "do", "does", "document", "documents", "duration", "file",
    "files", "find", "for", "from", "give", "had", "has", "have", "how", "i", "in",
    "into", "is", "it", "listed", "long", "many", "me", "mentioned", "much", "my",
    "of", "on", "or", "period", "say", "says", "should", "show", "some", "stated",
    "tell", "the", "there", "this", "to", "uploaded", "was", "were", "what", "when",
    "where", "which", "who", "will", "with", "would", "written", "your", "about",
}


def _tokenize(query: str) -> list[str]:
    words = re.findall(r"[a-z0-9]+", query.lower())
    filtered = [w for w in words if len(w) >= 2 and w not in _STOP_WORDS]
    return filtered or words


def _keyword_score(content: str, query: str, terms: list[str]) -> float:
    low = content.lower()
    if not terms:
        return 0.0
    matched = sum(1 for t in terms if t in low)
    if matched == 0:
        return 0.0
    score = matched / len(terms)
    if query.strip().lower() in low:
        score += 0.5
    return round(score, 4)


def _best_snippet(content: str, terms: list[str], max_len: int = 240) -> str:
    compact = " ".join(content.split())
    if len(compact) <= max_len:
        return compact
    low = compact.lower()
    best_pos = 0
    for term in terms:
        pos = low.find(term)
        if pos != -1:
            best_pos = max(0, pos - 60)
            break
    if best_pos > 0:
        next_space = compact.find(" ", best_pos)
        if next_space != -1 and next_space < best_pos + 30:
            best_pos = next_space + 1
    end_pos = best_pos + max_len
    if end_pos < len(compact):
        last_space = compact.rfind(" ", best_pos, end_pos)
        if last_space > best_pos + max_len // 2:
            end_pos = last_space
    snippet = compact[best_pos:end_pos].strip()
    if best_pos > 0:
        snippet = "..." + snippet
    if end_pos < len(compact):
        snippet = snippet + "..."
    return snippet


def retrieve_user_chunks(
    db: Session,
    user: User,
    query: str,
    settings: Settings,
    *,
    document_id: uuid.UUID | None = None,
    limit: int = 5,
) -> tuple[list[tuple[DocumentChunk, Document, float]], Literal["hybrid", "keyword"]]:
    """
    Retrieves ONLY chunks belonging to the authenticated user (user_id filter applied BEFORE ranking).
    Uses PostgreSQL pgvector + FTS when configured; falls back cleanly to keyword scoring otherwise.
    """
    terms = _tokenize(query)
    if not terms:
        return [], "keyword"

    embedder = get_embedding_provider(settings)
    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    retrieval_mode: Literal["hybrid", "keyword"] = "keyword"
    vector_scores: dict[uuid.UUID, float] = {}

    if is_pg and embedder.enabled:
        try:
            q_vec = embedder.embed_texts([query])[0]
            retrieval_mode = "hybrid"
            doc_filter_sql = "AND c.document_id = :doc_id" if document_id else ""
            params: dict[str, object] = {
                "uid": str(user.id),
                "qvec": str(q_vec),
                "lim": limit * 3,
            }
            if document_id:
                params["doc_id"] = str(document_id)
            rows = db.execute(
                text(
                    f"""
                    SELECT c.id, (1 - (c.embedding <=> CAST(:qvec AS vector))) AS sim
                    FROM document_chunks c
                    WHERE c.user_id = :uid AND c.embedding IS NOT NULL {doc_filter_sql}
                    ORDER BY c.embedding <=> CAST(:qvec AS vector)
                    LIMIT :lim
                    """
                ),
                params,
            ).all()
            for cid, sim in rows:
                vector_scores[uuid.UUID(str(cid))] = max(0.0, float(sim or 0.0))
        except Exception:
            retrieval_mode = "keyword"

    # Strict ownership filter ALWAYS applied in SQL before ranking
    stmt = (
        select(DocumentChunk, Document)
        .join(Document, DocumentChunk.document_id == Document.id)
        .where(DocumentChunk.user_id == user.id, Document.user_id == user.id)
    )
    if document_id is not None:
        stmt = stmt.where(DocumentChunk.document_id == document_id)

    candidates = db.execute(stmt).all()
    ranked: list[tuple[DocumentChunk, Document, float]] = []
    for chunk, doc in candidates:
        kw = _keyword_score(chunk.content, query, terms)
        vec = vector_scores.get(chunk.id, 0.0)
        # Require substantive lexical relevance when using keyword mode so stray common words do not drag unrelated docs in
        min_kw = 0.4 if len(terms) >= 3 else 0.5
        if retrieval_mode == "keyword":
            if kw >= min_kw:
                ranked.append((chunk, doc, round(kw, 4)))
        else:
            combined = 0.55 * vec + 0.45 * kw
            if combined >= 0.35 or kw >= min_kw:
                ranked.append((chunk, doc, round(combined, 4)))

    ranked.sort(key=lambda item: item[2], reverse=True)
    return ranked[:limit], retrieval_mode


def search_vault(db: Session, user: User, query: str, settings: Settings, limit: int = 12) -> SearchResponse:
    q = query.strip()
    if not q:
        return SearchResponse(query=q, retrieval_mode="keyword", hits=[])
    like = f"%{q}%"
    hits: list[SearchHit] = []

    items = db.scalars(
        select(Item)
        .where(
            Item.user_id == user.id,
            Item.archived_at.is_(None),
            or_(
                Item.name.ilike(like),
                Item.brand.ilike(like),
                Item.merchant.ilike(like),
                Item.invoice_number.ilike(like),
                Item.serial_number.ilike(like),
                Item.notes.ilike(like),
            ),
        )
        .limit(limit)
    ).all()
    for item in items:
        detail = " · ".join(
            part
            for part in [item.brand, item.merchant, item.invoice_number, item.serial_number]
            if part
        )
        hits.append(
            SearchHit(
                hit_type="item",
                id=item.id,
                title=item.name,
                snippet=detail or f"Purchased {item.purchase_date.isoformat()}",
                action_url=f"/purchases/{item.id}",
                score=1.0,
            )
        )

    docs = db.scalars(
        select(Document)
        .where(Document.user_id == user.id, Document.original_filename.ilike(like))
        .limit(limit)
    ).all()
    for doc in docs:
        hits.append(
            SearchHit(
                hit_type="document",
                id=doc.id,
                title=doc.original_filename,
                snippet=f"Status: {doc.processing_status}",
                document_id=doc.id,
                action_url="/documents",
                score=0.9,
            )
        )

    chunk_results, mode = retrieve_user_chunks(db, user, q, settings, limit=limit)
    terms = _tokenize(q)
    for chunk, doc, score in chunk_results:
        hits.append(
            SearchHit(
                hit_type="chunk",
                id=chunk.id,
                title=doc.original_filename,
                snippet=_best_snippet(chunk.content, terms),
                page_number=chunk.page_number,
                document_id=doc.id,
                action_url=f"/documents?doc={doc.id}",
                score=score,
            )
        )

    hits.sort(key=lambda h: h.score, reverse=True)
    return SearchResponse(query=q, retrieval_mode=mode, hits=hits[:limit])


def ask_documents(
    db: Session,
    user: User,
    question: str,
    settings: Settings,
    *,
    document_id: uuid.UUID | None = None,
) -> AskResponse:
    if detect_prompt_injection(question) or is_off_topic_question(question):
        return AskResponse(
            answer=_SAFE_INJECTION_REFUSAL,
            citations=[],
            insufficient_evidence=True,
            retrieval_mode="keyword",
            llm_used=False,
            notice="ClaimGuard only answers questions grounded in your own uploaded documents.",
        )

    terms = _tokenize(question)
    results, mode = retrieve_user_chunks(db, user, question, settings, document_id=document_id, limit=5)

    if not results:
        return AskResponse(
            answer="I could not find matching evidence in your uploaded documents for that question. Upload the relevant invoice or warranty card, or check the document directly.",
            citations=[],
            insufficient_evidence=True,
            retrieval_mode=mode,
            llm_used=False,
            notice="Answers only draw from your own uploaded documents.",
        )

    excerpts = [
        {
            "document_id": doc.id,
            "document_name": doc.original_filename,
            "page_number": chunk.page_number,
            "content": chunk.content,
        }
        for chunk, doc, _score in results
    ]

    answerer = get_rag_answerer(settings)
    if answerer is not None:
        try:
            res = answerer.answer_rag(question, excerpts)
            citations = [
                Citation(
                    document_id=excerpts[idx - 1]["document_id"],
                    document_name=str(excerpts[idx - 1]["document_name"]),
                    page_number=excerpts[idx - 1]["page_number"],
                    excerpt=_best_snippet(str(excerpts[idx - 1]["content"]), terms, 220),
                )
                for idx in res.cited_chunk_indexes
            ]
            if res.blocked_reason == "ungrounded_number_blocked":
                # Fall back to verbatim excerpts instead of returning unverified numbers
                citations = [
                    Citation(
                        document_id=excerpts[idx - 1]["document_id"],
                        document_name=str(excerpts[idx - 1]["document_name"]),
                        page_number=excerpts[idx - 1]["page_number"],
                        excerpt=_best_snippet(str(excerpts[idx - 1]["content"]), terms, 260),
                    )
                    for idx in res.cited_chunk_indexes
                ]
                return AskResponse(
                    answer="A generated claim could not be verified verbatim against the cited page, so here are the exact source excerpts:\n"
                    + "\n".join(
                        f"- {c.document_name} (p.{c.page_number or '?'}): \"{c.excerpt}\""
                        for c in citations
                    ),
                    citations=citations,
                    insufficient_evidence=False,
                    retrieval_mode=mode,
                    llm_used=True,
                    notice="Verify dates and policy terms directly on the cited source page before filing a claim.",
                )
            return AskResponse(
                answer=res.answer,
                citations=citations,
                insufficient_evidence=res.insufficient_evidence or not citations,
                retrieval_mode=mode,
                llm_used=res.blocked_reason != "input_guard_blocked",
                notice="Verify dates and policy terms directly on the cited source page before filing a claim.",
            )
        except Exception:
            # Fall back to grounded excerpt display if external LLM fails
            pass

    citations = [
        Citation(
            document_id=doc.id,
            document_name=doc.original_filename,
            page_number=chunk.page_number,
            excerpt=_best_snippet(chunk.content, terms, 260),
        )
        for chunk, doc, _score in results[:3]
    ]
    top_lines = "\n".join(
        f"- {c.document_name} (p.{c.page_number or '?'}): \"{c.excerpt}\"" for c in citations
    )
    return AskResponse(
        answer=(
            "LLM synthesis is not configured, so here are the closest verbatim excerpts from your documents:\n"
            f"{top_lines}"
        ),
        citations=citations,
        insufficient_evidence=False,
        retrieval_mode=mode,
        llm_used=False,
        notice="Grounded excerpt mode (no external LLM configured). Verify exact clauses against your original document.",
    )
