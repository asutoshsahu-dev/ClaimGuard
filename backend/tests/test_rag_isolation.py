from fastapi.testclient import TestClient

from tests.conftest import make_minimal_pdf, register_and_headers


def test_rag_isolation_citations_and_insufficient_evidence(client: TestClient) -> None:
    alice = register_and_headers(client, "rag_alice@example.com")
    bob = register_and_headers(client, "rag_bob@example.com")

    alice_pdf = make_minimal_pdf(
        [
            ["Invoice No: SECRET-ALICE-99", "Product: Stealth Laptop"],
            ["Battery pack warranty is 18 months from invoice date."],
        ]
    )
    up = client.post(
        "/api/v1/documents",
        headers=alice,
        files={"file": ("alice_warranty.pdf", alice_pdf, "application/pdf")},
    )
    assert up.status_code == 201

    # Bob MUST NEVER see Alice's document chunks in search or RAG ask
    bob_search = client.get("/api/v1/search?q=SECRET-ALICE-99", headers=bob).json()
    assert bob_search["hits"] == []

    bob_ask = client.post(
        "/api/v1/assistant/ask",
        headers=bob,
        json={"question": "What is the battery warranty for SECRET-ALICE-99?"},
    ).json()
    assert bob_ask["insufficient_evidence"] is True
    assert bob_ask["citations"] == []

    # Alice gets page-2 citation pointing to her exact document
    alice_ask = client.post(
        "/api/v1/assistant/ask",
        headers=alice,
        json={"question": "How long is the battery pack warranty?"},
    ).json()
    assert alice_ask["insufficient_evidence"] is False
    assert alice_ask["citations"][0]["document_name"] == "alice_warranty.pdf"
    assert alice_ask["citations"][0]["page_number"] == 2

    # Natural-language question with meta/filler terms still retrieves page-2 citation
    alice_nl = client.post(
        "/api/v1/assistant/ask",
        headers=alice,
        json={"question": "What warranty period is stated in my documents?"},
    ).json()
    assert alice_nl["insufficient_evidence"] is False
    assert alice_nl["citations"][0]["document_name"] == "alice_warranty.pdf"
    assert alice_nl["citations"][0]["page_number"] == 2

    # Unrelated question returns insufficient evidence
    missing = client.post(
        "/api/v1/assistant/ask",
        headers=alice,
        json={"question": "What is my refrigerator compressor policy?"},
    ).json()
    assert missing["insufficient_evidence"] is True
