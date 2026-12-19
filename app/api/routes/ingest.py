import logging
import secrets
from pathlib import Path
from fastapi import APIRouter, UploadFile, File, HTTPException, Header
from app.core.config import get_settings
from app.guardrails import scan_and_redact_pii
from app.ingestion.loaders import load_file, SUPPORTED
from app.ingestion.chunker import chunk_documents
from app.rag.vectorstore import add_documents

logger = logging.getLogger("hr_nexus.api.ingest")
router = APIRouter()
settings = get_settings()

@router.post("/ingest")
async def ingest(file: UploadFile = File(...), x_admin_key: str = Header(default="")):
    if not settings.admin_api_key or not secrets.compare_digest(x_admin_key, settings.admin_api_key):
        raise HTTPException(status_code=401, detail="Invalid or unconfigured admin key")

    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in SUPPORTED:
        raise HTTPException(status_code=400, detail=f"Supported: {', '.join(sorted(SUPPORTED))}")

    upload_dir = Path(settings.upload_dir)
    upload_dir.mkdir(parents=True, exist_ok=True)

    dest = upload_dir / Path(file.filename).name
    dest.write_bytes(await file.read())

    docs = load_file(dest)

    # Scan & handle PII according to INGEST_PII_ACTION (redact | flag | block)
    pii_found: set[str] = set()
    pii_chunks = 0
    action = settings.ingest_pii_action.lower()

    for doc in docs:
        res = scan_and_redact_pii(doc.page_content)
        if res.has_pii:
            pii_found.update(res.found_types)
            pii_chunks += 1
            if action == "block":
                dest.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=422,
                    detail=f"Upload blocked: PII detected ({', '.join(sorted(pii_found))})",
                )
            elif action == "redact":
                doc.page_content = res.sanitized_text
            doc.metadata["pii_flagged"] = True
            doc.metadata["pii_types"] = sorted(res.found_types)

    chunks = chunk_documents(docs)
    ids = add_documents(chunks)

    if pii_found:
        logger.warning(
            "PII handled during document ingestion",
            extra={"extra_data": {"file": dest.name, "action": action, "pii_types": sorted(pii_found)}},
        )

    return {
        "message": "Document indexed",
        "file": dest.name,
        "chunks": len(chunks),
        "ids_created": len(ids),
        "pii_action": action,
        "pii_detected": sorted(pii_found),
        "pii_docs_affected": pii_chunks,
    }
