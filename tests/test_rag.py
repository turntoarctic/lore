from lore.rag.chunking import chunk_text
from lore.rag.embeddings import HashingEmbedder
from lore.rag.pipeline import ingest_document, retrieve
from lore.rag.vectorstore import InMemoryVectorStore

SKY_DOC = (
    "The sky is blue on a clear day.\n\n"
    "Sunlight scatters in the atmosphere and makes the sky look blue."
)
CODE_DOC = (
    "Python is a programming language for scripting.\n\n"
    "Developers use the interpreter to run python code and build applications."
)


def test_chunk_text_paragraph_aware() -> None:
    text = "\n\n".join(f"Paragraph {i} " + "word " * 30 for i in range(4))
    chunks = chunk_text(text, size=200, overlap=50)
    assert len(chunks) > 1
    assert all(len(chunk) <= 200 for chunk in chunks)
    assert chunk_text("", 800, 100) == []


async def test_retrieve_returns_expected_top_hit() -> None:
    embedder = HashingEmbedder()
    store = InMemoryVectorStore()

    count_a = await ingest_document(
        store=store,
        embedder=embedder,
        doc_id="doc-sky",
        filename="sky.txt",
        content=SKY_DOC,
        chunk_size=800,
        chunk_overlap=100,
    )
    await ingest_document(
        store=store,
        embedder=embedder,
        doc_id="doc-code",
        filename="code.txt",
        content=CODE_DOC,
        chunk_size=800,
        chunk_overlap=100,
    )
    assert count_a >= 1

    hits = await retrieve(store, embedder, "the sky is blue", k=4)
    assert hits
    assert hits[0].doc_id == "doc-sky"
    assert hits[0].filename == "sky.txt"
    assert hits[0].score > 0
    assert "sky" in hits[0].snippet.lower()

    store.remove_document("doc-sky")
    hits_after = await retrieve(store, embedder, "the sky is blue", k=4)
    assert all(hit.doc_id != "doc-sky" for hit in hits_after)
