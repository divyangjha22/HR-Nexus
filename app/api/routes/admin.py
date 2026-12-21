import json
import secrets
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from app.core.config import BASE_DIR, get_settings
from app.guardrails import scan_and_redact_pii
from app.ingestion.chunker import chunk_documents
from app.ingestion.loaders import SUPPORTED, load_file
from app.rag.vectorstore import add_documents
from app.services.audit import get_audit_logs, get_audit_summary

router = APIRouter(prefix="/admin")
settings = get_settings()

REPORTS_DIR = BASE_DIR / "evals" / "reports"
DATASET_PATH = BASE_DIR / "evals" / "datasets" / "hr_golden.jsonl"


def require_admin(x_admin_key: str = Header(default="")) -> None:
    if not settings.admin_api_key or not secrets.compare_digest(x_admin_key, settings.admin_api_key):
        raise HTTPException(status_code=401, detail="Invalid or unconfigured admin key")


@router.get("/overview", dependencies=[Depends(require_admin)])
def overview():
    return {
        "summary": get_audit_summary(),
        "config": {
            "app_env": settings.app_env,
            "active_llm_provider": settings.active_llm_provider,
            "active_llm_model": settings.active_llm_model,
            "router_llm_model": settings.router_llm_model or "(inherited)",
            "grader_llm_model": settings.grader_llm_model or "(inherited)",
            "synthesizer_llm_model": settings.synthesizer_llm_model or "(inherited)",
            "embedding_model": settings.embedding_model,
            "pinecone_index": settings.pinecone_index_name,
            "pinecone_namespace": settings.pinecone_namespace,
            "top_k": settings.top_k,
            "max_retries": settings.max_retries,
            "enable_input_guardrails": settings.enable_input_guardrails,
            "redact_pii_in_queries": settings.redact_pii_in_queries,
            "ingest_pii_action": settings.ingest_pii_action,
            "supported_formats": sorted(SUPPORTED),
            "log_format": settings.log_format,
            "log_llm_io": settings.log_llm_io,
        },
    }


@router.get("/audit", dependencies=[Depends(require_admin)])
def audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    source: str | None = Query(default=None),
    guardrail: str | None = Query(default=None),
    search: str | None = Query(default=None),
):
    items = get_audit_logs(
        limit=limit,
        source=source or None,
        guardrail=guardrail or None,
        search=search or None,
    )
    return {"items": items, "count": len(items)}


@router.get("/documents", dependencies=[Depends(require_admin)])
def list_documents():
    files = []
    for label, folder_str in [("uploads", settings.upload_dir), ("sample_kb", settings.sample_kb_dir)]:
        folder = Path(folder_str)
        if not folder.exists():
            continue
        for p in sorted(folder.iterdir()):
            if not p.is_file():
                continue
            stat = p.stat()
            files.append(
                {
                    "name": p.name,
                    "location": label,
                    "extension": p.suffix.lower() or "—",
                    "supported": p.suffix.lower() in SUPPORTED,
                    "size_kb": round(stat.st_size / 1024, 2),
                    "modified_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
                }
            )
    return {"files": files, "count": len(files), "supported_formats": sorted(SUPPORTED)}


@router.post("/ingest-sample", dependencies=[Depends(require_admin)])
def ingest_sample_kb():
    folder = Path(settings.sample_kb_dir)
    if not folder.exists():
        raise HTTPException(status_code=404, detail=f"Sample KB directory not found: {folder}")

    files = [p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in SUPPORTED]
    if not files:
        raise HTTPException(
            status_code=404,
            detail=f"No supported files found in sample_kb (supported: {', '.join(sorted(SUPPORTED))})",
        )

    all_docs = []
    pii_found: set[str] = set()
    action = settings.ingest_pii_action.lower()

    for path in files:
        docs = load_file(path)
        for doc in docs:
            res = scan_and_redact_pii(doc.page_content)
            if res.has_pii:
                pii_found.update(res.found_types)
                if action == "block":
                    raise HTTPException(
                        status_code=422,
                        detail=f"Batch ingest blocked on {path.name}: PII detected ({', '.join(sorted(res.found_types))})",
                    )
                if action == "redact":
                    doc.page_content = res.sanitized_text
                doc.metadata["pii_flagged"] = True
                doc.metadata["pii_types"] = sorted(res.found_types)
        all_docs.extend(docs)

    chunks = chunk_documents(all_docs)
    ids = add_documents(chunks)
    return {
        "message": "Sample KB indexed",
        "files_processed": len(files),
        "file_names": [f.name for f in files],
        "chunks": len(chunks),
        "ids_created": len(ids),
        "pii_action": action,
        "pii_detected": sorted(pii_found),
    }


@router.get("/evals/reports", dependencies=[Depends(require_admin)])
def list_eval_reports():
    if not REPORTS_DIR.exists():
        return {"reports": []}

    reports = []
    for p in sorted(REPORTS_DIR.glob("*.json"), reverse=True):
        try:
            data = json.loads(p.read_text(encoding="utf-8-sig"))
            reports.append({"filename": p.name, "summary": data.get("summary", {})})
        except (OSError, json.JSONDecodeError):
            continue
    return {"reports": reports}


@router.get("/evals/reports/{filename}", dependencies=[Depends(require_admin)])
def get_eval_report(filename: str):
    if Path(filename).name != filename or not filename.endswith(".json"):
        raise HTTPException(status_code=400, detail="Invalid report filename")

    reports_root = REPORTS_DIR.resolve()
    target = (reports_root / filename).resolve()
    if not target.is_file() or target.parent != reports_root:
        raise HTTPException(status_code=404, detail="Evaluation report not found")

    try:
        return json.loads(target.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail=f"Corrupt report JSON: {exc}") from exc


@router.get("/evals/dataset", dependencies=[Depends(require_admin)])
def get_eval_dataset():
    if not DATASET_PATH.exists():
        return {"cases": []}
    try:
        cases = [
            json.loads(line)
            for line in DATASET_PATH.read_text(encoding="utf-8-sig").splitlines()
            if line.strip()
        ]
        return {"cases": cases}
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail=f"Invalid JSONL dataset: {exc}") from exc


@router.post("/evals/run", dependencies=[Depends(require_admin)])
def trigger_eval_run():
    if not DATASET_PATH.exists():
        raise HTTPException(status_code=404, detail="Golden dataset hr_golden.jsonl not found")

    try:
        from evals.run_evals import run_suite

        run_suite(DATASET_PATH)
        files = sorted(REPORTS_DIR.glob("*.json"), reverse=True)
        if not files:
            raise HTTPException(status_code=500, detail="Evaluation completed but no report file was generated")
        newest = files[0]
        return {"filename": newest.name, "report": json.loads(newest.read_text(encoding="utf-8-sig"))}
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail=f"Dataset JSONL error: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    