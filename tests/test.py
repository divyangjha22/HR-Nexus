import sys
import json
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings
from app.services.ingestion import load_file, chunk_documents

settings = get_settings()

docs = load_file(Path("data/sample_kb/company_hr_handbook.md"))
chunked_docs = chunk_documents(docs)

print(json.dumps(settings.model_dump(), indent=4, ensure_ascii=False, default=str))
print(" ")

print("=" * 80)
print(f"Loaded {len(docs)} documents, chunked into {len(chunked_docs)} chunks.")
print(f"Chunked Docs: {(json.dumps(chunked_docs, indent=4, ensure_ascii=False, default=str))}")
print(" ")

print("=" * 80)
