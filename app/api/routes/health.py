from fastapi import APIRouter
from app.core.config import get_settings
from app.ingestion.loaders import SUPPORTED

router = APIRouter()
settings = get_settings()


@router.get("/health")
def health():
    return {
        "status": "ok",
        "service": settings.app_name,
        "provider": settings.active_llm_provider,
        "model": settings.active_llm_model,
        "ingest_pii_action": settings.ingest_pii_action,
        "supported_formats": sorted(SUPPORTED),
    }