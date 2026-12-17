import hashlib
import time
from pathlib import Path
from pinecone import Pinecone , ServerlessSpec
from langchain_pinecone import PineconeVectorStore
from langchain_huggingface import HuggingFaceEmbeddings
from app.core.config import get_settings

settings = get_settings()

_embeddings = None
_vectorstore = None

EMBEDDING_DIMENSIONS = {
    "all-minilm-l6-v2": 384,
    "sentence-transformers/all-minilm-l6-v2": 384,
    "all-mpnet-base-v2": 768,
    "sentence-transformers/all-mpnet-base-v2": 768,
    "bge-small-en-v1.5": 384,
    "baai/bge-small-en-v1.5": 384,
    "bge-base-en-v1.5": 768,
    "baai/bge-base-en-v1.5": 768,
    "bge-large-en-v1.5": 1024,
    "baai/bge-large-en-v1.5": 1024,
}

def get_embedding_dimension(model_name: str | None = None) -> int:
    name = (model_name or settings.embedding_model or "").strip()
    if not name: raise RuntimeError("Embedding model is not configured")
    normalized = name.lower()

    if normalized in EMBEDDING_DIMENSIONS: return EMBEDDING_DIMENSIONS[normalized]
    if "all-minilm" in normalized: return 384
    if "all-mpnet" in normalized: return 768

    raise ValueError(
        f"Unsupported embedding model '{model_name or settings.embedding_model}' for Pinecone. "
        "Add the matching dimension to EMBEDDING_DIMENSIONS."
    )

def get_embeddings():
    global _embeddings
    if _embeddings is None:
        model_name = settings.embedding_model or "sentence-transformers/all-MiniLM-L6-v2"
        _embeddings = HuggingFaceEmbeddings(
            model_name=model_name,
            model_kwargs={"device": "cpu"}, # Optional: specify device ('cpu', 'cuda', or 'mps') and normalization
            encode_kwargs={"normalize_embeddings": True},
        )
    return _embeddings

def ensure_index():
    if not settings.pinecone_api_key:
        raise RuntimeError("PINECONE_API_KEY is missing")
    desired_dimension = get_embedding_dimension()
    pc = Pinecone(api_key=settings.pinecone_api_key)
    names = [x["name"] for x in pc.list_indexes()]

    if settings.pinecone_index_name in names:
        index_info = pc.describe_index(settings.pinecone_index_name)
        current_dimension = getattr(index_info, "dimension", None)

        if current_dimension is None and isinstance(index_info, dict):
            current_dimension = index_info.get("dimension")

        if current_dimension is not None and current_dimension != desired_dimension:
            raise ValueError(
                f"Pinecone index '{settings.pinecone_index_name}' has dimension {current_dimension}, "
                f"but embedding model '{settings.embedding_model}' requires {desired_dimension}. "
                "Update your embedding model or manually recreate the index."
            )

    if settings.pinecone_index_name not in [x["name"] for x in pc.list_indexes()]:
        pc.create_index(
            name=settings.pinecone_index_name,
            dimension=desired_dimension,
            metric="cosine",
            spec=ServerlessSpec(cloud="aws", region="us-east-1"),
        )
        while not pc.describe_index(settings.pinecone_index_name).status["ready"]:
            time.sleep(1)

    return pc.Index(settings.pinecone_index_name)

def get_vectorstore():
    global _vectorstore
    if _vectorstore is None:
        index = ensure_index()
        _vectorstore = PineconeVectorStore(index=index, embedding=get_embeddings(), namespace=settings.pinecone_namespace)

    return _vectorstore

def get_retriever():
    return get_vectorstore().as_retriever(search_kwargs={"k": settings.top_k})

def _build_chunk_id(doc) -> str:
    source = Path(str(doc.metadata.get("source", "unknown"))).name
    start_index = doc.metadata.get("start_index", "")
    raw = f"{source}|{start_index}|{doc.page_content}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()

def add_documents(chunks):
    store = get_vectorstore()
    ids = [_build_chunk_id(doc) for doc in chunks]
    return store.add_documents(chunks, ids=ids)
