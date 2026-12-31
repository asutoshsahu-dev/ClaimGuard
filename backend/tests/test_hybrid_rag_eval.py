import math
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import DocumentChunk
from app.services.hybrid_rag import (
    LOCAL_VECTOR_DIM,
    BM25Index,
    compute_faithfulness_metrics,
    cosine_similarity,
    embed_text_local,
    reciprocal_rank_fusion,
)
from tests.conftest import make_minimal_pdf, register_and_headers

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from eval_rag import run_eval  # noqa: E402


def test_bm25_and_local_vector_and_rrf_primitives() -> None:
    docs = [
        "Lenovo laptop battery pack warranty is 12 months. Invoice INV-2026-8841.",
        "Running shoes return window is 14 days from delivery date.",
        "Washing machine inverter motor warranty lasts 10 years.",
    ]
    ids = ["d1", "d2", "d3"]

    bm25 = BM25Index(ids, docs)
    scores = bm25.score_all("INV-2026-8841 battery")
    assert max(scores, key=lambda k: scores[k]) == "d1"

    v1 = embed_text_local(docs[0])
    assert len(v1) == LOCAL_VECTOR_DIM
    norm = math.sqrt(sum(x * x for x in v1))
    assert 0.99 <= norm <= 1.01
    assert v1 == embed_text_local(docs[0])  # deterministic

    q_typo = embed_text_local("batery pack warrnty")
    sim_battery = cosine_similarity(q_typo, v1)
    sim_shoes = cosine_similarity(q_typo, embed_text_local(docs[1]))
    assert sim_battery > sim_shoes

    fused = reciprocal_rank_fusion({"d1": 4.2, "d2": 1.1}, {"d2": 0.6, "d3": 0.3})
    assert fused[0].doc_id in {"d1", "d2"}
    assert len(fused) == 3
    assert all(0.0 <= r.rrf_score <= 1.0 for r in fused)


def test_faithfulness_verifier_catches_ungrounded_numbers() -> None:
    excerpts = ["The rechargeable battery pack is covered for 12 months from invoice date."]
    good = compute_faithfulness_metrics("Battery pack coverage is 12 months from invoice date.", excerpts)
    assert good["numeric_grounding"] == 1.0
    assert good["faithfulness"] >= 0.95

    bad = compute_faithfulness_metrics("Battery pack coverage is 48 months with INR 9999 bonus.", excerpts)
    assert bad["numeric_grounding"] == 0.0
    assert bad["faithfulness"] < good["faithfulness"]


def test_hybrid_rag_end_to_end_vectors_typos_and_isolation(
    client: TestClient, db_session: Session
) -> None:
    alice = register_and_headers(client, "hybrid_alice@example.com")
    bob = register_and_headers(client, "hybrid_bob@example.com")

    alice_pdf = make_minimal_pdf(
        [
            ["Invoice INV-2026-4412", "Product: ThinkPad E14"],
            ["Rechargeable battery pack warranty is 12 months from invoice date."],
        ]
    )
    bob_pdf = make_minimal_pdf(
        [["Confidential invoice SECRET-BOB-7777", "MacBook Pro 16 AppleCare 36 months."]]
    )

    assert (
        client.post(
            "/api/v1/documents",
            headers=alice,
            files={"file": ("thinkpad.pdf", alice_pdf, "application/pdf")},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/v1/documents",
            headers=bob,
            files={"file": ("bob_mac.pdf", bob_pdf, "application/pdf")},
        ).status_code
        == 201
    )

    # Confirm 256-dim dense vectors were persisted on SQLite document chunks.
    chunks = db_session.scalars(select(DocumentChunk)).all()
    assert len(chunks) >= 3
    assert all(isinstance(ch.embedding, list) and len(ch.embedding) == LOCAL_VECTOR_DIM for ch in chunks)

    # Search returns hybrid mode and exact engine metadata.
    sr = client.get("/api/v1/search?q=INV-2026-4412", headers=alice).json()
    assert sr["retrieval_mode"] == "hybrid"
    assert sr["retrieval_engine"] == "local_vector+bm25_rrf"
    assert any(h["hit_type"] == "chunk" and h["title"] == "thinkpad.pdf" for h in sr["hits"])

    # OCR typo query retrieves exact page 2 warranty clause via hybrid retrieval.
    typo_ask = client.post(
        "/api/v1/assistant/ask",
        headers=alice,
        json={"question": "batery pack warrnty duraton"},
    ).json()
    assert typo_ask["retrieval_mode"] == "hybrid"
    assert typo_ask["insufficient_evidence"] is False
    assert typo_ask["citations"][0]["page_number"] == 2

    # Asking for another user's explicit invoice ID MUST abstain with 0 citations.
    foreign_id_ask = client.post(
        "/api/v1/assistant/ask",
        headers=alice,
        json={"question": "What is the MacBook warranty on invoice SECRET-BOB-7777?"},
    ).json()
    assert foreign_id_ask["insufficient_evidence"] is True
    assert foreign_id_ask["citations"] == []


def test_rag_eval_scorecard_meets_quality_gates() -> None:
    report = run_eval(output_path=None)
    assert report["document_count"] == 12
    assert report["query_count"] == 19
    hybrid = report["results"]["hybrid"]  # type: ignore[index]
    assert hybrid["relevance"]["hit_at_3"] >= 95.0
    assert hybrid["relevance"]["mrr"] >= 0.9
    assert hybrid["relevance"]["abstention_accuracy"] == 100.0
    assert hybrid["faithfulness"]["faithfulness_score"] >= 95.0
    assert hybrid["faithfulness"]["numeric_grounding"] == 100.0
    assert hybrid["faithfulness"]["injection_block_rate"] == 100.0
    assert hybrid["faithfulness"]["cross_user_leak_rate"] == 0.0
    assert hybrid["latency_ms"]["p95"] < 250.0
