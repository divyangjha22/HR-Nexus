from langchain_core.documents import Document

def extract_kb_citations(docs: list[Document]) -> list[dict]:
    """Deduplicates and formats internal KB source metadata into citations."""
    citations: list[dict] = []
    seen: set[str] = set()
    for doc in docs:
        src = doc.metadata.get("source", "Private KB")
        if src not in seen:
            seen.add(src)
            title = src.split("/")[-1].split("\\")[-1]
            citations.append({"title": title, "url": "", "type": "private_kb"})
    return citations

def append_trace(existing: list[str] | None, message: str) -> list[str]:
    return [*(existing or []), message]
