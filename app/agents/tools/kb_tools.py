from langchain_core.documents import Document
from app.rag.vectorstore import get_retriever


def kb_search_tool(query: str) -> list[Document]:
    """Retrieves top-k policy chunks from the private Pinecone HR knowledge base."""
    return get_retriever().invoke(query)