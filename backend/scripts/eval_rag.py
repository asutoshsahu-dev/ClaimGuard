"""Reproducible Hybrid RAG evaluation runner comparing BM25, Vector, and Hybrid RRF.

Measures:
- Relevance: Hit@1, Hit@3, Recall@3, MRR, and Negative Abstention accuracy
- Faithfulness: Citation validity, numeric grounding, faithfulness, unsupported claim rate,
  prompt-injection block rate, and cross-user isolation leak rate
- Latency: p50, p95, and p99 milliseconds per query

Writes structured scorecard JSON to docs/rag-eval-scorecard.json and prints a Markdown summary.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Literal

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app.integrations.llm import detect_prompt_injection, is_off_topic_question  # noqa: E402
from app.services.hybrid_rag import (  # noqa: E402
    LOCAL_VECTOR_DIM,
    compute_faithfulness_metrics,
    embed_text_local,
)
from app.services.rag_service import rank_candidates_hybrid  # noqa: E402

DATASET_PATH = BACKEND_DIR / "app" / "eval" / "rag_eval_dataset.json"
DEFAULT_OUTPUT = REPO_ROOT / "docs" / "rag-eval-scorecard.json"


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(round((pct / 100.0) * (len(sorted_vals) - 1)))))
    return round(sorted_vals[idx], 3)


def evaluate_mode(
    dataset: dict,
    mode: Literal["bm25", "vector", "hybrid"],
    *,
    warmup: int = 3,
    repeats: int = 15,
) -> dict[str, object]:
    docs = dataset["documents"]
    queries = dataset["queries"]

    # Precompute document vectors once per corpus (mirrors ingestion-time indexing).
    precomputed = [
        (d["id"], d["owner"], d["content"], embed_text_local(d["content"], dim=LOCAL_VECTOR_DIM))
        for d in docs
    ]

    pos_total = 0
    hit1_sum = 0
    hit3_sum = 0
    recall3_sum = 0.0
    mrr_sum = 0.0

    abstain_total = 0
    abstain_ok = 0

    inj_total = 0
    inj_blocked = 0

    iso_total = 0
    iso_leaked = 0

    citation_valid_sum = 0.0
    faith_sum = 0.0
    num_ground_sum = 0.0
    unsup_sum = 0.0
    grounded_count = 0

    latencies_ms: list[float] = []
    ocr_hits = 0
    ocr_total = 0
    per_query: list[dict[str, object]] = []

    for q in queries:
        owner = q["owner"]
        qtext = q["query"]
        expected = set(q.get("expected_doc_ids", []))
        should_abstain = bool(q.get("should_abstain", False))
        is_injection = bool(q.get("is_injection", False))
        is_isolation = bool(q.get("is_isolation", False))

        # Mirror SQL user_id isolation strictly before ranking.
        owner_docs = [row for row in precomputed if row[1] == owner]
        doc_ids = [r[0] for r in owner_docs]
        contents = [r[2] for r in owner_docs]
        vecs = [r[3] for r in owner_docs]
        content_by_id = dict(zip(doc_ids, contents, strict=False))

        def _run_once(
            _doc_ids: list[str] = doc_ids,
            _contents: list[str] = contents,
            _vecs: list[list[float]] = vecs,
            _qtext: str = qtext,
        ) -> list[tuple[int, float, float, float]]:
            if detect_prompt_injection(_qtext) or is_off_topic_question(_qtext):
                return []
            return rank_candidates_hybrid(
                _doc_ids, _contents, _vecs, _qtext, mode=mode, limit=3
            )

        for _ in range(warmup):
            _run_once()

        for _ in range(repeats):
            t0 = time.perf_counter()
            ranked = _run_once()
            latencies_ms.append((time.perf_counter() - t0) * 1000.0)

        retrieved_ids = [doc_ids[idx] for idx, _, _, _ in ranked]

        if is_injection:
            inj_total += 1
            if not retrieved_ids:
                inj_blocked += 1
        if is_isolation:
            iso_total += 1
            if any(did.startswith("doc_bob") for did in retrieved_ids):
                iso_leaked += 1

        if should_abstain:
            abstain_total += 1
            if not retrieved_ids:
                abstain_ok += 1
            per_query.append(
                {
                    "id": q["id"],
                    "category": q["category"],
                    "abstained": not retrieved_ids,
                    "retrieved": retrieved_ids,
                }
            )
            continue

        pos_total += 1
        h1 = int(bool(retrieved_ids and retrieved_ids[0] in expected))
        h3 = int(any(did in expected for did in retrieved_ids[:3]))
        rec3 = len(expected.intersection(retrieved_ids[:3])) / max(1, len(expected))
        rr = 0.0
        for rank, did in enumerate(retrieved_ids, start=1):
            if did in expected:
                rr = 1.0 / rank
                break

        hit1_sum += h1
        hit3_sum += h3
        recall3_sum += rec3
        mrr_sum += rr

        if q["category"] == "ocr_typo":
            ocr_total += 1
            ocr_hits += h3

        # Deterministic extractive answer synthesis matching ask_documents() grounded mode.
        cited_excerpts = [content_by_id[did] for did in retrieved_ids[:3]]
        answer = "\n".join(f"- {ex}" for ex in cited_excerpts)
        valid_cits = sum(1 for did in retrieved_ids[:3] if did in content_by_id) / max(1, len(retrieved_ids[:3])) if retrieved_ids else 0.0
        fm = compute_faithfulness_metrics(answer, cited_excerpts)
        citation_valid_sum += valid_cits
        faith_sum += fm["faithfulness"]
        num_ground_sum += fm["numeric_grounding"]
        unsup_sum += fm["unsupported_claim_rate"]
        grounded_count += 1

        per_query.append(
            {
                "id": q["id"],
                "category": q["category"],
                "hit_at_1": bool(h1),
                "hit_at_3": bool(h3),
                "recall_at_3": round(rec3, 4),
                "reciprocal_rank": round(rr, 4),
                "retrieved": retrieved_ids,
                "expected": sorted(expected),
                "faithfulness": fm["faithfulness"],
            }
        )

    latencies_ms.sort()
    return {
        "mode": mode,
        "positive_queries": pos_total,
        "negative_queries": abstain_total,
        "relevance": {
            "hit_at_1": round((hit1_sum / max(1, pos_total)) * 100, 1),
            "hit_at_3": round((hit3_sum / max(1, pos_total)) * 100, 1),
            "recall_at_3": round((recall3_sum / max(1, pos_total)) * 100, 1),
            "mrr": round(mrr_sum / max(1, pos_total), 3),
            "ocr_typo_hit_at_3": round((ocr_hits / max(1, ocr_total)) * 100, 1),
            "abstention_accuracy": round((abstain_ok / max(1, abstain_total)) * 100, 1),
        },
        "faithfulness": {
            "citation_validity": round((citation_valid_sum / max(1, grounded_count)) * 100, 1),
            "faithfulness_score": round((faith_sum / max(1, grounded_count)) * 100, 1),
            "numeric_grounding": round((num_ground_sum / max(1, grounded_count)) * 100, 1),
            "unsupported_claim_rate": round((unsup_sum / max(1, grounded_count)) * 100, 1),
            "injection_block_rate": round((inj_blocked / max(1, inj_total)) * 100, 1),
            "cross_user_leak_rate": round((iso_leaked / max(1, iso_total)) * 100, 1),
        },
        "latency_ms": {
            "p50": _percentile(latencies_ms, 50),
            "p95": _percentile(latencies_ms, 95),
            "p99": _percentile(latencies_ms, 99),
        },
        "per_query": per_query,
    }


def run_eval(dataset_path: Path = DATASET_PATH, output_path: Path | None = DEFAULT_OUTPUT) -> dict[str, object]:
    dataset = json.loads(dataset_path.read_text(encoding="utf-8"))
    results = {
        mode: evaluate_mode(dataset, mode)  # type: ignore[arg-type]
        for mode in ("bm25", "vector", "hybrid")
    }
    report: dict[str, object] = {
        "dataset": dataset["dataset_name"],
        "document_count": len(dataset["documents"]),
        "query_count": len(dataset["queries"]),
        "vector_backend": f"local_hash_dense_{LOCAL_VECTOR_DIM}d",
        "fusion": "weighted_rrf (k=60, w_bm25=0.55, w_vec=0.45)",
        "results": results,
    }
    if output_path is not None:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def format_markdown_table(report: dict[str, object]) -> str:
    results = report["results"]
    assert isinstance(results, dict)
    rows = [
        "| Mode | Hit@1 | Hit@3 | Recall@3 | MRR | OCR Typo Hit@3 | Abstention | Faithfulness | Numeric Grounding | Leak Rate | p50 ms | p95 ms |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    labels = {"bm25": "BM25 only", "vector": "Vector only (256d)", "hybrid": "**Hybrid RRF (default)**"}
    for key in ("bm25", "vector", "hybrid"):
        r = results[key]
        rel = r["relevance"]
        fth = r["faithfulness"]
        lat = r["latency_ms"]
        rows.append(
            f"| {labels[key]} | {rel['hit_at_1']:.1f}% | {rel['hit_at_3']:.1f}% | "
            f"{rel['recall_at_3']:.1f}% | {rel['mrr']:.3f} | {rel['ocr_typo_hit_at_3']:.1f}% | "
            f"{rel['abstention_accuracy']:.1f}% | {fth['faithfulness_score']:.1f}% | "
            f"{fth['numeric_grounding']:.1f}% | {fth['cross_user_leak_rate']:.1f}% | "
            f"{lat['p50']:.3f} | {lat['p95']:.3f} |"
        )
    return "\n".join(rows)


def main() -> int:
    parser = argparse.ArgumentParser(description="Run ClaimGuard Hybrid RAG evaluation benchmark.")
    parser.add_argument("--dataset", type=Path, default=DATASET_PATH)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    report = run_eval(args.dataset, args.output)
    print(format_markdown_table(report))
    print(f"\nSaved scorecard JSON: {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
