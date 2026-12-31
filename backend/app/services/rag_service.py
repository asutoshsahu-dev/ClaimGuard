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
from app.services.hybrid_rag import (
    LOCAL_VECTOR_DIM,
    BM25Index,
    cosine_similarity,
    embed_text_local,
    extract_query_identifiers,
    lexical_content_overlap,
    reciprocal_rank_fusion,
    specific_entity_match,
)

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


def rank_candidates_hybrid(
    doc_ids: list[str],
    contents: list[str],
    stored_vectors: list[list[float] | None],
    query: str,
    *,
    external_vector_scores: dict[str, float] | None = None,
    mode: Literal["hybrid", "bm25", "vector"] = "hybrid",
    limit: int = 5,
    rrf_k: int = 60,
    bm25_weight: float = 0.55,
    vector_weight: float = 0.45,
) -> list[tuple[int, float, float, float]]:
    """Ranks candidate chunks using BM25, dense vector cosine similarity, or weighted RRF.

    Returns list of (candidate_index, final_score, bm25_score, vector_score).
    """
    if not doc_ids or not query.strip():
        return []
    terms = _tokenize(query)
    if not terms:
        return []

    id_to_idx = {did: i for i, did in enumerate(doc_ids)}
    explicit_ids = extract_query_identifiers(query)

    # If the user asked for an explicit invoice/serial ID, restrict candidates to chunks containing it.
    if explicit_ids:
        matched_indices = [
            i for i, c in enumerate(contents) if any(eid in c.lower() for eid in explicit_ids)
        ]
        if not matched_indices:
            return []
        allowed_set = set(matched_indices)
    else:
        allowed_set = set(range(len(doc_ids)))

    bm25_scores: dict[str, float] = {}
    if mode in ("hybrid", "bm25"):
        bm25_idx = BM25Index(doc_ids, contents)
        bm25_scores = {
            did: s for did, s in bm25_idx.score_all(query).items() if id_to_idx[did] in allowed_set
        }

    vector_scores: dict[str, float] = {}
    if mode in ("hybrid", "vector"):
        if external_vector_scores:
            vector_scores = {
                did: max(0.0, float(s))
                for did, s in external_vector_scores.items()
                if did in id_to_idx and id_to_idx[did] in allowed_set
            }
        else:
            q_vec = embed_text_local(query, dim=LOCAL_VECTOR_DIM)
            for idx in allowed_set:
                did = doc_ids[idx]
                doc_vec = stored_vectors[idx]
                if not doc_vec or len(doc_vec) != LOCAL_VECTOR_DIM:
                    doc_vec = embed_text_local(contents[idx], dim=LOCAL_VECTOR_DIM)
                sim = cosine_similarity(q_vec, doc_vec)
                if sim > 0.0:
                    vector_scores[did] = round(sim, 6)

    if mode == "bm25":
        min_ov = 0.4 if len(terms) >= 3 else 0.5
        out = []
        for did, b_score in sorted(bm25_scores.items(), key=lambda x: x[1], reverse=True):
            idx = id_to_idx[did]
            if not explicit_ids and not specific_entity_match(query, contents[idx]):
                continue
            ov = lexical_content_overlap(query, contents[idx])
            if explicit_ids or ov >= min_ov or b_score >= 2.0:
                out.append((idx, round(b_score, 4), round(b_score, 4), 0.0))
        return out[:limit]

    if mode == "vector":
        out = []
        for did, v_score in sorted(vector_scores.items(), key=lambda x: x[1], reverse=True):
            idx = id_to_idx[did]
            if not explicit_ids and not specific_entity_match(query, contents[idx]):
                continue
            if explicit_ids or v_score >= 0.22:
                out.append((idx, round(v_score, 4), 0.0, round(v_score, 4)))
        return out[:limit]

    fused = reciprocal_rank_fusion(
        bm25_scores,
        vector_scores,
        k=rrf_k,
        bm25_weight=bm25_weight,
        vector_weight=vector_weight,
    )
    min_ov = 0.35 if len(terms) >= 3 else 0.5
    results: list[tuple[int, float, float, float]] = []
    for item in fused:
        idx = id_to_idx[item.doc_id]
        if not explicit_ids and not specific_entity_match(query, contents[idx]):
            continue
        ov = lexical_content_overlap(query, contents[idx])
        qualifies = (
            bool(explicit_ids)
            or ov >= min_ov
            or (item.vector_score >= 0.32 and item.bm25_score >= 0.6)
            or item.vector_score >= 0.45
        )
        if qualifies:
            results.append((idx, round(item.rrf_score, 4), item.bm25_score, item.vector_score))
        if len(results) >= limit:
            break
    return results


def retrieve_user_chunks(
    db: Session,
    user: User,
    query: str,
    settings: Settings,
    *,
    document_id: uuid.UUID | None = None,
    limit: int = 5,
) -> tuple[list[tuple[DocumentChunk, Document, float]], Literal["hybrid", "keyword"]]:
    chunks, mode, _engine = retrieve_user_chunks_detailed(
        db, user, query, settings, document_id=document_id, limit=limit
    )
    return chunks, mode


def retrieve_user_chunks_detailed(
    db: Session,
    user: User,
    query: str,
    settings: Settings,
    *,
    document_id: uuid.UUID | None = None,
    limit: int = 5,
) -> tuple[list[tuple[DocumentChunk, Document, float]], Literal["hybrid", "keyword"], str]:
    """Retrieves ONLY chunks belonging to the authenticated user (user_id filter applied BEFORE ranking).

    Runs Hybrid BM25 + Vector Reciprocal Rank Fusion:
    - On PostgreSQL with an external embedding provider: pgvector cosine + Okapi BM25 RRF.
    - Otherwise: local 256-dim dense char/word vector cosine + Okapi BM25 RRF.
    """
    terms = _tokenize(query)
    if not terms:
        return [], "keyword", "none"

    embedder = get_embedding_provider(settings)
    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    external_vec_scores: dict[str, float] | None = None
    engine = "local_vector+bm25_rrf"

    if is_pg and embedder.enabled:
        try:
            q_vec = embedder.embed_texts([query])[0]
            doc_filter_sql = "AND c.document_id = :doc_id" if document_id else ""
            params: dict[str, object] = {
                "uid": str(user.id),
                "qvec": str(q_vec),
                "lim": max(limit * 4, 20),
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
            external_vec_scores = {str(cid): max(0.0, float(sim or 0.0)) for cid, sim in rows}
            engine = "pgvector+bm25_rrf"
        except Exception:
            external_vec_scores = None
            engine = "local_vector+bm25_rrf"

    # Strict ownership filter ALWAYS applied in SQL before ranking.
    stmt = (
        select(DocumentChunk, Document)
        .join(Document, DocumentChunk.document_id == Document.id)
        .where(DocumentChunk.user_id == user.id, Document.user_id == user.id)
    )
    if document_id is not None:
        stmt = stmt.where(DocumentChunk.document_id == document_id)

    candidates = db.execute(stmt).all()
    if not candidates:
        return [], "hybrid", engine

    doc_ids = [str(chunk.id) for chunk, _ in candidates]
    contents = [chunk.content for chunk, _ in candidates]
    stored_vectors = [chunk.embedding if isinstance(chunk.embedding, list) else None for chunk, _ in candidates]

    ranked_indices = rank_candidates_hybrid(
        doc_ids,
        contents,
        stored_vectors,
        query,
        external_vector_scores=external_vec_scores,
        mode="hybrid",
        limit=limit,
    )
    results = [(candidates[idx][0], candidates[idx][1], score) for idx, score, _, _ in ranked_indices]
    return results, "hybrid", engine


def search_vault(db: Session, user: User, query: str, settings: Settings, limit: int = 12) -> SearchResponse:
    q = query.strip()
    if not q:
        return SearchResponse(query=q, retrieval_mode="hybrid", retrieval_engine="local_vector+bm25_rrf", hits=[])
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

    chunk_results, mode, engine = retrieve_user_chunks_detailed(db, user, q, settings, limit=limit)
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
    return SearchResponse(query=q, retrieval_mode=mode, retrieval_engine=engine, hits=hits[:limit])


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
            retrieval_mode="hybrid",
            retrieval_engine="guardrail",
            llm_used=False,
            notice="ClaimGuard only answers questions grounded in your own uploaded documents.",
        )

    terms = _tokenize(question)
    results, mode, engine = retrieve_user_chunks_detailed(
        db, user, question, settings, document_id=document_id, limit=5
    )

    if not results:
        return AskResponse(
            answer="I could not find matching evidence in your uploaded documents for that question. Upload the relevant invoice or warranty card, or check the document directly.",
            citations=[],
            insufficient_evidence=True,
            retrieval_mode=mode,
            retrieval_engine=engine,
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
                    retrieval_engine=engine,
                    llm_used=True,
                    notice="Verify dates and policy terms directly on the cited source page before filing a claim.",
                )
            return AskResponse(
                answer=res.answer,
                citations=citations,
                insufficient_evidence=res.insufficient_evidence or not citations,
                retrieval_mode=mode,
                retrieval_engine=engine,
                llm_used=res.blocked_reason != "input_guard_blocked",
                notice="Verify dates and policy terms directly on the cited source page before filing a claim.",
            )
        except Exception:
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
        retrieval_engine=engine,
        llm_used=False,
        notice="Grounded excerpt mode (hybrid BM25 + vector RRF). Verify exact clauses against your original document.",
    )
