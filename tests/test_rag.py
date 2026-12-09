import pytest

from lore.rag.chunking import chunk_text
from lore.rag.embeddings import HashingEmbedder
from lore.rag.pipeline import ingest_document, retrieve
from lore.rag.vectorstore import InMemoryVectorStore, VectorStore


@pytest.fixture
def embedder() -> HashingEmbedder:
    return HashingEmbedder()


@pytest.fixture
def store() -> InMemoryVectorStore:
    return InMemoryVectorStore()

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
        workspace_id="ws-default",
        filename="sky.txt",
        content=SKY_DOC,
        chunk_size=800,
        chunk_overlap=100,
    )
    await ingest_document(
        store=store,
        embedder=embedder,
        doc_id="doc-code",
        workspace_id="ws-default",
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


async def test_retrieve_respects_workspace(store: VectorStore, embedder: HashingEmbedder) -> None:
    await ingest_document(store=store, embedder=embedder, doc_id="d1", workspace_id="ws-a", filename="a.txt", content="机器学习基础")
    await ingest_document(store=store, embedder=embedder, doc_id="d2", workspace_id="ws-b", filename="b.txt", content="机器学习基础")
    hits = await retrieve(store, embedder, "机器学习", k=4, workspace_id="ws-a")
    assert {h.doc_id for h in hits} == {"d1"}


async def test_workspace_filter_applies_before_topk(store: VectorStore, embedder: HashingEmbedder) -> None:
    # ws-b holds the best global match; a top-k-then-filter implementation
    # would slice it first and return nothing for ws-a.
    await ingest_document(store=store, embedder=embedder, doc_id="d-a", workspace_id="ws-a", filename="a.txt", content="quantum physics notes")
    await ingest_document(store=store, embedder=embedder, doc_id="d-b", workspace_id="ws-b", filename="b.txt", content="quantum physics notes with extra detail")
    hits = await retrieve(store, embedder, "quantum physics notes with extra detail", k=1, workspace_id="ws-a")
    assert [h.doc_id for h in hits] == ["d-a"]
