"""Hybrid RAG retrieval primitives: Okapi BM25, local dense hash vectors, RRF fusion, and faithfulness scoring."""

from __future__ import annotations

import difflib
import hashlib
import math
import re
from collections import Counter
from dataclasses import dataclass

LOCAL_VECTOR_DIM = 256

_STOP_WORDS = frozenset(
    {
        "a", "an", "and", "any", "all", "are", "as", "at", "be", "been", "being", "by",
        "can", "check", "could", "do", "does", "document", "documents", "file", "files",
        "find", "for", "from", "give", "had", "has", "have", "how", "i", "in", "into",
        "is", "it", "listed", "long", "many", "me", "mentioned", "much", "my", "of",
        "on", "or", "say", "says", "should", "show", "some", "stated", "tell", "the",
        "there", "this", "to", "uploaded", "was", "were", "what", "when", "where",
        "which", "who", "will", "with", "would", "written", "your", "about", "please",
    }
)

# Domain synonym clusters map user paraphrases to canonical concepts for both BM25 and local vectors.
_SYNONYM_GROUPS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("warranty", ("warrant", "warranties", "guarantee", "guaranteed", "cover", "coverage", "covered", "protect", "protection")),
    ("return", ("returns", "returnable", "refund", "refundable", "exchange", "replace", "replacement", "moneyback")),
    ("expire", ("expires", "expiry", "expiration", "expired", "ending", "valid", "validity", "duration", "period", "months", "year", "years")),
    ("invoice", ("receipt", "bill", "order", "purchase", "tax", "inv")),
    ("battery", ("batteries", "cell", "cells", "powerpack")),
    ("charger", ("adapter", "power", "charging", "brick", "cable")),
    ("screen", ("display", "panel", "oled", "lcd", "pixel", "pixels")),
    ("cancel", ("cancellation", "cancelled", "terminate", "unsubscribe", "stop", "autopay")),
    ("trial", ("trials", "free", "promo", "introductory", "renew", "renewal", "charge", "billing")),
    ("exclusion", ("exclude", "excluded", "void", "voided", "damage", "liquid", "physical", "accident")),
    ("claim", ("repair", "service", "inspection", "support", "rma")),
)

_SYNONYM_MAP: dict[str, str] = {}
for _canon, _members in _SYNONYM_GROUPS:
    _SYNONYM_MAP[_canon] = _canon
    for _m in _members:
        _SYNONYM_MAP[_m] = _canon


def _light_stem(token: str) -> str:
    if len(token) <= 3 or token.isdigit():
        return token
    for suffix in ("ation", "ment", "ness", "able", "ible", "ying", "ing", "ies", "ied", "ers", "ed", "es", "s"):
        if token.endswith(suffix) and len(token) - len(suffix) >= 3:
            if suffix in ("ies", "ied"):
                return token[: -len(suffix)] + "y"
            return token[: -len(suffix)]
    return token


def tokenize_raw(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+(?:[-'][a-z0-9]+)*", text.lower())


def tokenize_bm25(text: str, *, include_identifiers: bool = True) -> list[str]:
    """Tokenizes text into stop-word-filtered, stemmed, synonym-aware tokens while keeping exact IDs."""
    raw = tokenize_raw(text)
    out: list[str] = []
    for tok in raw:
        if include_identifiers and any(ch.isdigit() for ch in tok) and "-" in tok:
            out.append(tok)
            for part in tok.split("-"):
                if part:
                    out.append(part)
            continue
        for part in tok.split("-"):
            if not part or (len(part) < 2 and not part.isdigit()):
                continue
            if part in _STOP_WORDS:
                continue
            out.append(part)
            stemmed = _light_stem(part)
            if stemmed != part and len(stemmed) >= 3:
                out.append(stemmed)
            canon = _SYNONYM_MAP.get(part) or _SYNONYM_MAP.get(stemmed)
            if canon and canon != part:
                out.append(f"__syn_{canon}")
    return out


def _feature_bucket(feature: str, dim: int = LOCAL_VECTOR_DIM) -> tuple[int, float]:
    digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
    val = int.from_bytes(digest, "little")
    idx = val % dim
    sign = 1.0 if ((val >> 32) & 1) == 0 else -1.0
    return idx, sign


def embed_text_local(text: str, dim: int = LOCAL_VECTOR_DIM) -> list[float]:
    """Deterministic L2-normalized local dense vector combining word, concept, and char n-gram features.

    Used automatically when no external embedding API is configured so Hybrid RAG (BM25 + vector RRF)
    still runs with zero external dependencies and tolerates OCR typos and paraphrases.
    """
    vec = [0.0] * dim
    raw = tokenize_raw(text)
    if not raw:
        return vec

    weighted_features: list[tuple[str, float]] = []
    for tok in raw:
        for part in tok.split("-"):
            if not part or part in _STOP_WORDS:
                continue
            weighted_features.append((f"w:{part}", 1.4))
            stemmed = _light_stem(part)
            if stemmed != part:
                weighted_features.append((f"s:{stemmed}", 1.0))
            canon = _SYNONYM_MAP.get(part) or _SYNONYM_MAP.get(stemmed)
            if canon:
                weighted_features.append((f"c:{canon}", 1.8))
            # Character 3-5 grams handle OCR glitches (e.g. "batery" vs "battery", "invoce" vs "invoice").
            if len(part) >= 4 and not part.isdigit():
                padded = f"^{part}$"
                for n in (3, 4):
                    if len(padded) >= n:
                        for i in range(len(padded) - n + 1):
                            weighted_features.append((f"g{n}:{padded[i : i + n]}", 0.35))
        if "-" in tok and any(ch.isdigit() for ch in tok):
            weighted_features.append((f"id:{tok}", 2.2))

    # Bigrams boost multi-word domain phrases such as "return window" or "battery pack".
    filtered_words = [w for part in raw for w in part.split("-") if w and w not in _STOP_WORDS]
    for i in range(len(filtered_words) - 1):
        weighted_features.append((f"b:{filtered_words[i]}_{filtered_words[i + 1]}", 0.9))

    for feat, weight in weighted_features:
        idx, sign = _feature_bucket(feat, dim)
        vec[idx] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0.0:
        inv = 1.0 / norm
        vec = [round(v * inv, 6) for v in vec]
    return vec


def cosine_similarity(a: list[float] | None, b: list[float] | None) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    na = 0.0
    nb = 0.0
    for x, y in zip(a, b, strict=False):
        dot += x * y
        na += x * x
        nb += y * y
    denom = math.sqrt(na) * math.sqrt(nb)
    if denom <= 0.0:
        return 0.0
    return max(0.0, dot / denom)


class BM25Index:
    """Okapi BM25 lexical ranker with smoothed IDF and document-length normalization."""

    def __init__(self, doc_ids: list[str], documents: list[str], *, k1: float = 1.5, b: float = 0.75) -> None:
        self.k1 = k1
        self.b = b
        self.doc_ids = doc_ids
        self.doc_tokens = [tokenize_bm25(doc) for doc in documents]
        self.doc_freqs: list[Counter[str]] = [Counter(toks) for toks in self.doc_tokens]
        self.doc_lens = [len(toks) for toks in self.doc_tokens]
        self.n_docs = len(documents)
        self.avg_dl = (sum(self.doc_lens) / self.n_docs) if self.n_docs > 0 else 1.0

        df: Counter[str] = Counter()
        for counts in self.doc_freqs:
            for term in counts:
                df[term] += 1
        self.idf: dict[str, float] = {}
        for term, freq in df.items():
            # Smoothed non-negative IDF (Robertson-Sparck Jones variant).
            self.idf[term] = math.log(1.0 + (self.n_docs - freq + 0.5) / (freq + 0.5))

    def score_all(self, query: str) -> dict[str, float]:
        q_terms = tokenize_bm25(query)
        if not q_terms or self.n_docs == 0:
            return {}
        q_low = query.strip().lower()
        scores: dict[str, float] = {}
        for idx, doc_id in enumerate(self.doc_ids):
            tf_map = self.doc_freqs[idx]
            dl = self.doc_lens[idx]
            if dl == 0:
                continue
            denom_norm = self.k1 * (1.0 - self.b + self.b * (dl / max(1.0, self.avg_dl)))
            score = 0.0
            for term in set(q_terms):
                tf = tf_map.get(term, 0)
                if tf == 0:
                    continue
                idf = self.idf.get(term, 0.0)
                score += idf * ((tf * (self.k1 + 1.0)) / (tf + denom_norm))
            # Boost exact hyphenated identifiers present verbatim.
            if any(ch.isdigit() for ch in q_low) and "-" in q_low:
                for q_tok in tokenize_raw(query):
                    if "-" in q_tok and any(ch.isdigit() for ch in q_tok) and q_tok in tf_map:
                        score += 2.0
            if score > 0.0:
                scores[doc_id] = round(score, 6)
        return scores


@dataclass(frozen=True)
class FusedResult:
    doc_id: str
    rrf_score: float
    bm25_score: float
    vector_score: float
    bm25_rank: int | None
    vector_rank: int | None


def reciprocal_rank_fusion(
    bm25_scores: dict[str, float],
    vector_scores: dict[str, float],
    *,
    k: int = 60,
    bm25_weight: float = 0.55,
    vector_weight: float = 0.45,
) -> list[FusedResult]:
    """Combines BM25 and dense vector rankings using weighted Reciprocal Rank Fusion (RRF)."""
    bm25_ranked = sorted(
        ((did, s) for did, s in bm25_scores.items() if s > 0.0),
        key=lambda item: item[1],
        reverse=True,
    )
    vec_ranked = sorted(
        ((did, s) for did, s in vector_scores.items() if s > 0.0),
        key=lambda item: item[1],
        reverse=True,
    )

    bm25_rank_map = {did: rank for rank, (did, _) in enumerate(bm25_ranked, start=1)}
    vec_rank_map = {did: rank for rank, (did, _) in enumerate(vec_ranked, start=1)}

    all_ids = set(bm25_rank_map) | set(vec_rank_map)
    if not all_ids:
        return []

    max_possible = (bm25_weight + vector_weight) / (k + 1)
    fused: list[FusedResult] = []
    for did in all_ids:
        b_rank = bm25_rank_map.get(did)
        v_rank = vec_rank_map.get(did)
        raw_rrf = 0.0
        if b_rank is not None:
            raw_rrf += bm25_weight / (k + b_rank)
        if v_rank is not None:
            raw_rrf += vector_weight / (k + v_rank)
        norm_rrf = round(raw_rrf / max_possible, 6) if max_possible > 0 else 0.0
        fused.append(
            FusedResult(
                doc_id=did,
                rrf_score=norm_rrf,
                bm25_score=round(bm25_scores.get(did, 0.0), 6),
                vector_score=round(vector_scores.get(did, 0.0), 6),
                bm25_rank=b_rank,
                vector_rank=v_rank,
            )
        )

    fused.sort(key=lambda r: (r.rrf_score, r.bm25_score, r.vector_score), reverse=True)
    return fused


def compute_faithfulness_metrics(answer: str, cited_excerpts: list[str]) -> dict[str, float]:
    """Deterministic faithfulness scorer verifying numeric and lexical grounding against cited excerpts."""
    if not answer.strip():
        return {"faithfulness": 0.0, "numeric_grounding": 1.0, "unsupported_claim_rate": 1.0}
    if not cited_excerpts:
        return {"faithfulness": 0.0, "numeric_grounding": 0.0, "unsupported_claim_rate": 1.0}

    evidence_text = " ".join(cited_excerpts).lower()
    evidence_nums = set(re.findall(r"\d+(?:\.\d+)?", evidence_text))
    evidence_tokens = set(tokenize_bm25(evidence_text))

    answer_nums = re.findall(r"\d+(?:\.\d+)?", answer)
    if answer_nums:
        grounded_nums = sum(1 for n in answer_nums if n in evidence_nums)
        numeric_grounding = grounded_nums / len(answer_nums)
    else:
        numeric_grounding = 1.0

    # Split answer into content lines/sentences (ignoring boilerplate headers).
    raw_units = [
        unit.strip()
        for unit in re.split(r"[\n.!?]+", answer)
        if unit.strip() and not unit.lower().startswith("llm synthesis is not configured")
    ]
    supported = 0
    checked = 0
    for unit in raw_units:
        toks = [t for t in tokenize_bm25(unit) if not t.startswith("__syn_")]
        if not toks:
            continue
        checked += 1
        overlap = sum(1 for t in toks if t in evidence_tokens) / len(toks)
        if overlap >= 0.45:
            supported += 1

    claim_support = (supported / checked) if checked > 0 else 1.0
    faithfulness = round(0.6 * claim_support + 0.4 * numeric_grounding, 4)
    return {
        "faithfulness": faithfulness,
        "numeric_grounding": round(numeric_grounding, 4),
        "unsupported_claim_rate": round(1.0 - claim_support, 4),
    }


# Words common across almost all ClaimGuard documents cannot prove relevance alone
# when a query names a specific product or identifier absent from the chunk.
_GENERIC_DOMAIN_CONCEPTS = frozenset(
    {
        "warranty",
        "return",
        "expire",
        "invoice",
        "claim",
        "cancel",
        "trial",
        "exclusion",
        "days",
        "day",
        "left",
        "policy",
        "window",
        "plan",
        "terms",
        "details",
        "item",
        "matches",
        "applies",
        "carry",
        "carries",
        "long",
        "months",
        "month",
        "years",
        "year",
    }
)


def extract_query_identifiers(query: str) -> list[str]:
    """Extracts explicit invoice/serial/order IDs (tokens containing digits and hyphens or mixed uppercase/digit codes)."""
    ids: list[str] = []
    for tok in re.findall(r"[A-Za-z0-9][A-Za-z0-9-]{3,}", query):
        has_digit = any(ch.isdigit() for ch in tok)
        has_alpha = any(ch.isalpha() for ch in tok)
        if has_digit and has_alpha and ("-" in tok or len(tok) >= 6):
            ids.append(tok.lower())
    return ids


def _trigrams(word: str) -> set[str]:
    if len(word) < 3:
        return {word}
    padded = f"^{word}$"
    return {padded[i : i + 3] for i in range(len(padded) - 2)}


def _has_fuzzy_token_match(word: str, candidate_words: list[str], *, min_jaccard: float = 0.48) -> bool:
    """Handles minor OCR/spelling errors using trigram Jaccard plus sequence-similarity guards."""
    if len(word) < 4:
        return False
    w_tri = _trigrams(word)
    for cw in candidate_words:
        if len(cw) < 4 or abs(len(cw) - len(word)) > 2:
            continue
        c_tri = _trigrams(cw)
        inter = len(w_tri & c_tri)
        if inter == 0:
            continue
        union = len(w_tri | c_tri)
        if (inter / union) < min_jaccard:
            continue
        # Guard against unrelated suffix-sharing words (e.g. "bicycle" vs "cycle").
        ratio = difflib.SequenceMatcher(None, word, cw).ratio()
        if (word[0] == cw[0] and ratio >= 0.78) or ratio >= 0.88:
            return True
    return False


def lexical_content_overlap(query: str, content: str) -> float:
    """Computes fraction of substantive query tokens matched (exact, stem, synonym, or OCR-fuzzy)."""
    q_raw = [t for t in tokenize_raw(query) for t in t.split("-") if t and len(t) >= 2 and t not in _STOP_WORDS]
    if not q_raw:
        return 0.0
    c_raw = [t for t in tokenize_raw(content) for t in t.split("-") if t and len(t) >= 2 and t not in _STOP_WORDS]
    c_tokens = set(tokenize_bm25(content))
    matched = 0
    for word in q_raw:
        stemmed = _light_stem(word)
        canon = _SYNONYM_MAP.get(word) or _SYNONYM_MAP.get(stemmed)
        if (
            word in c_tokens
            or stemmed in c_tokens
            or (canon and f"__syn_{canon}" in c_tokens)
            or (word in content.lower())
            or _has_fuzzy_token_match(word, c_raw)
        ):
            matched += 1
    return matched / len(q_raw)


def specific_entity_match(query: str, content: str) -> bool:
    """Returns True if at least one non-generic subject word from the query matches the chunk.

    Prevents out-of-corpus queries such as "return my carbon road bicycle" from matching
    unrelated shoe/router documents solely on generic words like "return" or "warranty".
    """
    q_raw = [t for t in tokenize_raw(query) for t in t.split("-") if t and len(t) >= 2 and t not in _STOP_WORDS]
    specific = []
    for w in q_raw:
        stemmed = _light_stem(w)
        canon = _SYNONYM_MAP.get(w) or _SYNONYM_MAP.get(stemmed)
        if w in _GENERIC_DOMAIN_CONCEPTS or stemmed in _GENERIC_DOMAIN_CONCEPTS:
            continue
        if canon and canon in _GENERIC_DOMAIN_CONCEPTS and w not in {"refund", "exchange", "replace", "replacement", "battery", "charger", "screen"}:
            continue
        specific.append(w)
    if not specific:
        return True
    c_raw = [t for t in tokenize_raw(content) for t in t.split("-") if t and len(t) >= 2 and t not in _STOP_WORDS]
    c_tokens = set(tokenize_bm25(content))
    for w in specific:
        stemmed = _light_stem(w)
        canon = _SYNONYM_MAP.get(w) or _SYNONYM_MAP.get(stemmed)
        if (
            w in c_tokens
            or stemmed in c_tokens
            or (canon and f"__syn_{canon}" in c_tokens)
            or (w in content.lower())
            or _has_fuzzy_token_match(w, c_raw)
        ):
            return True
    return False
