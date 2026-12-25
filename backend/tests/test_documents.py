from fastapi.testclient import TestClient

from tests.conftest import make_minimal_pdf, register_and_headers


def test_upload_security_duplicates_and_deletion(client: TestClient) -> None:
    alice = register_and_headers(client, "doc_alice@example.com")
    bob = register_and_headers(client, "doc_bob@example.com")

    # Spoofed executable disguised as PDF is rejected by magic bytes
    bad_type = client.post(
        "/api/v1/documents",
        headers=alice,
        files={"file": ("evil.pdf", b"MZfake-exe-payload", "application/pdf")},
    )
    assert bad_type.status_code == 400

    # Oversized upload (> 1 MB in test env) rejected
    big = client.post(
        "/api/v1/documents",
        headers=alice,
        files={"file": ("big.pdf", b"%PDF-1.4\n" + b"a" * (1024 * 1024 + 10), "application/pdf")},
    )
    assert big.status_code == 413

    # Valid upload succeeds and duplicate SHA-256 is detected
    pdf = make_minimal_pdf([["Invoice No: DUP-1", "Warranty: 12 months battery"]])
    up1 = client.post(
        "/api/v1/documents",
        headers=alice,
        files={"file": ("../path/traversal/laptop.pdf", pdf, "application/pdf")},
    )
    assert up1.status_code == 201
    doc_id = up1.json()["id"]
    assert up1.json()["original_filename"] == "laptop.pdf"
    assert up1.json()["duplicate_of_existing"] is False

    up2 = client.post(
        "/api/v1/documents",
        headers=alice,
        files={"file": ("laptop-copy.pdf", pdf, "application/pdf")},
    )
    assert up2.status_code == 201
    assert up2.json()["duplicate_of_existing"] is True
    assert up2.json()["id"] == doc_id

    # Cross-user download and deletion blocked
    assert client.get(f"/api/v1/documents/{doc_id}/download", headers=bob).status_code == 404
    assert client.delete(f"/api/v1/documents/{doc_id}", headers=bob).status_code == 404

    # Owner download works with nosniff header
    dl = client.get(f"/api/v1/documents/{doc_id}/download", headers=alice)
    assert dl.status_code == 200
    assert dl.headers["x-content-type-options"] == "nosniff"

    # Deleting document cascades chunks and removes search hit
    assert client.get("/api/v1/search?q=DUP-1", headers=alice).json()["hits"]
    assert client.delete(f"/api/v1/documents/{doc_id}", headers=alice).status_code == 204
    assert client.get("/api/v1/search?q=DUP-1", headers=alice).json()["hits"] == []
