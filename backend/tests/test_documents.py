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

    # Cross-user download, preview, and deletion blocked
    assert client.get(f"/api/v1/documents/{doc_id}/download", headers=bob).status_code == 404
    assert client.get(f"/api/v1/documents/{doc_id}/preview", headers=bob).status_code == 404
    assert client.delete(f"/api/v1/documents/{doc_id}", headers=bob).status_code == 404

    # Owner download works with nosniff header; preview serves inline
    dl = client.get(f"/api/v1/documents/{doc_id}/download", headers=alice)
    assert dl.status_code == 200
    assert dl.headers["x-content-type-options"] == "nosniff"
    assert "attachment" in dl.headers["content-disposition"]

    pv = client.get(f"/api/v1/documents/{doc_id}/preview", headers=alice)
    assert pv.status_code == 200
    assert pv.headers["x-content-type-options"] == "nosniff"
    assert pv.headers["content-disposition"].startswith("inline;")

    # Link to purchase and confirm item_name + document_type filter
    item = client.post(
        "/api/v1/items",
        headers=alice,
        json={
            "name": "Latitude Laptop",
            "purchase_date": "2026-01-10",
            "document_id": doc_id,
        },
    )
    assert item.status_code == 201
    retype = client.patch(
        f"/api/v1/documents/{doc_id}",
        headers=alice,
        json={"document_type": "warranty_card"},
    )
    assert retype.status_code == 200
    assert retype.json()["item_name"] == "Latitude Laptop"
    assert retype.json()["has_extraction"] is True

    filtered_match = client.get("/api/v1/documents?document_type=warranty_card", headers=alice).json()
    assert len(filtered_match) == 1
    assert filtered_match[0]["item_name"] == "Latitude Laptop"
    filtered_miss = client.get("/api/v1/documents?document_type=service_record", headers=alice).json()
    assert filtered_miss == []

    # Deleting document cascades chunks and removes search hit
    assert client.get("/api/v1/search?q=DUP-1", headers=alice).json()["hits"]
    assert client.delete(f"/api/v1/documents/{doc_id}", headers=alice).status_code == 204
    assert client.get("/api/v1/search?q=DUP-1", headers=alice).json()["hits"] == []

    # Direct upload linked to a purchase via form item_id (enforces user ownership)
    item_id = item.json()["id"]
    pdf2 = make_minimal_pdf([["Receipt: LINK-99"]])
    cross_user = client.post(
        "/api/v1/documents",
        headers=bob,
        data={"item_id": item_id},
        files={"file": ("linked.pdf", pdf2, "application/pdf")},
    )
    assert cross_user.status_code == 404

    linked_up = client.post(
        "/api/v1/documents",
        headers=alice,
        data={"item_id": item_id},
        files={"file": ("linked.pdf", pdf2, "application/pdf")},
    )
    assert linked_up.status_code == 201
    linked_doc_id = linked_up.json()["id"]
    assert linked_up.json()["item_id"] == item_id
    assert linked_up.json()["item_name"] == "Latitude Laptop"

    # Rename, add notes, mark reviewed, unlink, and cross-user link rejection
    renamed = client.patch(
        f"/api/v1/documents/{linked_doc_id}",
        headers=alice,
        json={
            "original_filename": "folder/Dell Receipt.pdf",
            "notes": "Keep for 2-year warranty claim",
            "processing_status": "completed",
        },
    )
    assert renamed.status_code == 200
    assert renamed.json()["original_filename"] == "folder Dell Receipt.pdf"
    assert renamed.json()["notes"] == "Keep for 2-year warranty claim"
    assert renamed.json()["processing_status"] == "completed"

    # Unlinking clears item_id and item_name
    unlinked = client.patch(
        f"/api/v1/documents/{linked_doc_id}",
        headers=alice,
        json={"item_id": None, "notes": ""},
    )
    assert unlinked.status_code == 200
    assert unlinked.json()["item_id"] is None
    assert unlinked.json()["item_name"] is None
    assert unlinked.json()["notes"] is None

    # Bob cannot link Alice's purchase to Bob's document
    bob_pdf = make_minimal_pdf([["Bob file"]])
    bob_doc = client.post(
        "/api/v1/documents",
        headers=bob,
        files={"file": ("bob.pdf", bob_pdf, "application/pdf")},
    )
    assert bob_doc.status_code == 201
    cross_link = client.patch(
        f"/api/v1/documents/{bob_doc.json()['id']}",
        headers=bob,
        json={"item_id": item_id},
    )
    assert cross_link.status_code == 404
