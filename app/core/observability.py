import logging
import time
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any
from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.outputs import LLMResult
from app.core.config import get_settings
from app.core.pricing import calculate_cost_usd

logger = logging.getLogger("hr_nexus.llm")
settings = get_settings()

@dataclass
class RequestMetrics:
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    total_cost_usd: float = 0.0
    llm_calls: int = 0
    call_details: list[dict[str, Any]] = field(default_factory=list)

request_metrics_ctx: ContextVar[RequestMetrics | None] = ContextVar("request_metrics", default=None)

def start_request_metrics() -> RequestMetrics:
    metrics = RequestMetrics()
    request_metrics_ctx.set(metrics)
    return metrics

def get_request_metrics() -> RequestMetrics | None:
    return request_metrics_ctx.get()

def _truncate(text: str) -> str:
    limit = settings.log_io_max_chars
    if len(text) <= limit:
        return text
    return text[:limit] + f"... [truncated {len(text) - limit} chars]"

def _extract_tokens(response: LLMResult) -> tuple[int, int]:
    """Extracts (input_tokens, output_tokens) across Gemini, OpenAI, Anthropic, Groq, and NVIDIA."""
    in_tok, out_tok = 0, 0

    # 1. Check llm_output (OpenAI / Groq / Anthropic style)
    llm_out = response.llm_output or {}
    usage = llm_out.get("token_usage") or llm_out.get("usage") or {}
    if isinstance(usage, dict):
        in_tok = int(usage.get("prompt_tokens") or usage.get("input_tokens") or 0)
        out_tok = int(usage.get("completion_tokens") or usage.get("output_tokens") or 0)

    # 2. Fallback to AIMessage.usage_metadata (LangChain v0.2+ standard, used by Gemini)
    if in_tok == 0 and out_tok == 0:
        for gen_list in response.generations:
            for gen in gen_list:
                msg = getattr(gen, "message", None)
                meta = getattr(msg, "usage_metadata", None)
                if isinstance(meta, dict):
                    in_tok += int(meta.get("input_tokens", 0))
                    out_tok += int(meta.get("output_tokens", 0))

    return in_tok, out_tok

class LLMObservabilityCallback(BaseCallbackHandler):
    def __init__(self, provider: str, model: str, role: str = "default"):
        self.provider = provider
        self.model = model
        self.role = role
        self._starts: dict[str, tuple[float, str]] = {}

    def on_llm_start(self, serialized: dict[str, Any], prompts: list[str], *, run_id, **kwargs: Any) -> None:
        prompt_text = "\n---\n".join(prompts)
        self._starts[str(run_id)] = (time.perf_counter(), prompt_text)

    def on_llm_end(self, response: LLMResult, *, run_id, **kwargs: Any) -> None:
        start_time, prompt_text = self._starts.pop(str(run_id), (time.perf_counter(), ""))
        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

        in_tok, out_tok = _extract_tokens(response)
        total_tok = in_tok + out_tok
        cost_usd = calculate_cost_usd(self.model, in_tok, out_tok)

        output_text = ""
        if response.generations and response.generations[0]:
            output_text = getattr(response.generations[0][0], "text", "") or ""

        event = {
            "event": "llm_call",
            "provider": self.provider,
            "model": self.model,
            "role": self.role,
            "latency_ms": latency_ms,
            "input_tokens": in_tok,
            "output_tokens": out_tok,
            "total_tokens": total_tok,
            "cost_usd": cost_usd,
        }
        if settings.log_llm_io:
            event["input_preview"] = _truncate(prompt_text)
            event["output_preview"] = _truncate(output_text)

        logger.info("LLM call completed", extra={"extra_data": event})

        metrics = get_request_metrics()
        if metrics is not None:
            metrics.input_tokens += in_tok
            metrics.output_tokens += out_tok
            metrics.total_tokens += total_tok
            metrics.total_cost_usd = round(metrics.total_cost_usd + cost_usd, 8)
            metrics.llm_calls += 1
            metrics.call_details.append(event)

    def on_llm_error(self, error: BaseException, *, run_id, **kwargs: Any) -> None:
        start_time, _ = self._starts.pop(str(run_id), (time.perf_counter(), ""))
        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)
        logger.error(
            "LLM call failed",
            extra={
                "extra_data": {
                    "event": "llm_error",
                    "provider": self.provider,
                    "model": self.model,
                    "role": self.role,
                    "latency_ms": latency_ms,
                    "error": str(error),
                }
            },
        )
