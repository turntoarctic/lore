CONTENT = (
    "The sky is blue on a clear day.\n\n"
    "Rainbows appear when sunlight refracts through water droplets in the air.\n\n"
    "The sun is bright and provides light for the entire solar system."
)


async def test_upload_list_delete(client, default_wid, auth) -> None:
    base = f"/api/workspaces/{default_wid}/documents"
    upload = await client.post(
        base,
        files={"file": ("notes.txt", CONTENT.encode("utf-8"), "text/plain")},
        headers=auth,
    )
    assert upload.status_code == 201
    body = upload.json()
    assert body["filename"] == "notes.txt"
    assert body["chunk_count"] >= 1
    doc_id = body["id"]

    listing = await client.get(base, headers=auth)
    assert listing.status_code == 200
    items = listing.json()["items"]
    assert len(items) == 1
    assert items[0]["id"] == doc_id
    assert items[0]["created_at"]

    deleted = await client.delete(f"{base}/{doc_id}", headers=auth)
    assert deleted.status_code == 204
    assert deleted.content == b""

    listing = await client.get(base, headers=auth)
    assert listing.json()["items"] == []


async def test_delete_missing_document_returns_404(client, default_wid, auth) -> None:
    response = await client.delete(
        f"/api/workspaces/{default_wid}/documents/does-not-exist", headers=auth
    )
    assert response.status_code == 404
