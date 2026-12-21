from fastapi import APIRouter
from app.api.routes.health import router as health_router
from app.api.routes.chat import router as chat_router
from app.api.routes.ingest import router as ingest_router
from app.api.routes.admin import router as admin_router

router = APIRouter(prefix="/api")
router.include_router(health_router, tags=["health"])
router.include_router(chat_router, tags=["chat"])
router.include_router(ingest_router, tags=["ingest"])
router.include_router(admin_router, tags=["admin"])