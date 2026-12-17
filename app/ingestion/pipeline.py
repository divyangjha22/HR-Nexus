import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(BASE_DIR))

from app.core.config import get_settings
from app.ingestion.loaders import load_file, SUPPORTED
from app.ingestion.chunker import chunk_documents
from app.rag.vectorstore import add_documents

def run_batch_ingestion() -> None:
    settings = get_settings()
    folder = Path(settings.sample_kb_dir)
    if not folder.exists():
        raise FileNotFoundError(f"Sample KB directory not found: {folder}")

    files = [p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in SUPPORTED]
    if not files:
        print(f"No supported files found in {folder} (supported: {sorted(SUPPORTED)})")
        return

    all_docs = []
    for path in files:
        all_docs.extend(load_file(path))

    chunks = chunk_documents(all_docs)
    ids = add_documents(chunks)
    print(f"Indexed {len(files)} files -> {len(chunks)} chunks -> {len(ids)} Pinecone vectors")

if __name__ == "__main__":
    run_batch_ingestion()
