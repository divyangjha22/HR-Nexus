import logging
import time
import uuid
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from app.agents.graph import ask
from app.core.config import get_settings
from app.core.logging import request_id_ctx
from app.core.observability import start_request_metrics
from app.guardrails import (
    scan_and_redact_pii,
    check_input_compliance,
    validate_and_format_output,
)
from app.services.audit import write_audit

logger = logging.getLogger("hr_nexus.api.chat")
settings = get_settings()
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
        sanitized_question = payload.question
        pii_types: list[str] = []
        guardrail_status = "passed"

        # 1. Input compliance & prompt-injection check
        if settings.enable_input_guardrails:
            compliance = check_input_compliance(payload.question)
            if not compliance.allowed:
                latency_ms = round((time.perf_counter() - start) * 1000, 2)
                write_audit(
                    question="[BLOCKED_BY_GUARDRAIL]",
                    source_used="guardrail_blocked",
                    trace=[compliance.reason],
                    request_id=req_id,
                    latency_ms=latency_ms,
                    guardrail_status=compliance.status,
                )
                return {
                    "request_id": req_id,
                    "answer": compliance.reason,
                    "source_used": "guardrail_blocked",
                    "trace": [f"Guardrail → BLOCKED ({compliance.status})"],
                    "citations": [],
                    "rewritten_query": "",
                    "guardrails": {"status": compliance.status, "pii_detected": []},
                    "metrics": {"latency_ms": latency_ms, "llm_calls": 0, "total_tokens": 0, "total_cost_usd": 0.0},
                }

        # 2. Input PII detection & redaction
        if settings.redact_pii_in_queries:
            pii = scan_and_redact_pii(payload.question)
            if pii.has_pii:
                pii_types = pii.found_types
                sanitized_question = pii.sanitized_text
                guardrail_status = "pii_redacted"
                logger.warning(
                    "PII redacted from user query",
                    extra={"extra_data": {"event": "pii_redacted_query", "pii_types": pii_types, "count": pii.count}},
                )

        # 3. Run LangGraph workflow
        result = ask(sanitized_question)

        # 4. Output validation & compliance disclaimer
        final_answer = validate_and_format_output(
            answer=result["answer"],
            source_used=result["source_used"],
            citations=result.get("citations", []),
        )

        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        pii_str = ",".join(pii_types)

        write_audit(
            question=sanitized_question,
            source_used=result["source_used"],
            trace=result.get("trace", []),
            request_id=req_id,
            total_tokens=metrics.total_tokens,
            total_cost_usd=metrics.total_cost_usd,
            latency_ms=latency_ms,
            llm_calls=metrics.llm_calls,
            pii_detected=pii_str,
            guardrail_status=guardrail_status,
        )

        return {
            "request_id": req_id,
            "answer": final_answer,
            "source_used": result["source_used"],
            "trace": result.get("trace", []),
            "citations": result.get("citations", []),
            "rewritten_query": result.get("current_query", sanitized_question),
            "guardrails": {"status": guardrail_status, "pii_detected": pii_types},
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
