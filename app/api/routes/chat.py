import logging
import time
import uuid
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from app.agents.graph import ask
from app.core.logging import request_id_ctx
from app.core.observability import start_request_metrics
from app.services.audit import write_audit

logger = logging.getLogger("hr_nexus.api.chat")
router = APIRouter()

class ChatRequest(BaseModel):
    question: str = Field(min_length=2, max_length=3000)

@router.post("/chat")
def chat(payload: ChatRequest):
    req_id = str(uuid.uuid4())
    request_id_ctx.set(req_id)
    metrics = start_request_metrics()
    start = time.perf_counter()

    try:
        result = ask(payload.question)
        latency_ms = round((time.perf_counter() - start) * 1000, 2)

        write_audit(
            question=payload.question,
            source_used=result["source_used"],
            trace=result.get("trace", []),
            request_id=req_id,
            total_tokens=metrics.total_tokens,
            total_cost_usd=metrics.total_cost_usd,
            latency_ms=latency_ms,
            llm_calls=metrics.llm_calls,
        )

        logger.info(
            "Chat request completed",
            extra={
                "extra_data": {
                    "event": "chat_completed",
                    "source_used": result["source_used"],
                    "latency_ms": latency_ms,
                    "total_tokens": metrics.total_tokens,
                    "total_cost_usd": metrics.total_cost_usd,
                    "llm_calls": metrics.llm_calls,
                }
            },
        )

        return {
            "request_id": req_id,
            "answer": result["answer"],
            "source_used": result["source_used"],
            "trace": result.get("trace", []),
            "citations": result.get("citations", []),
            "rewritten_query": result.get("current_query", payload.question),
            "metrics": {
                "latency_ms": latency_ms,
                "llm_calls": metrics.llm_calls,
                "input_tokens": metrics.input_tokens,
                "output_tokens": metrics.output_tokens,
                "total_tokens": metrics.total_tokens,
                "total_cost_usd": metrics.total_cost_usd,
            },
        }
    except Exception as exc:
        logger.exception("Chat request failed")
        raise HTTPException(status_code=500, detail="Internal server error processing chat request") from exc
