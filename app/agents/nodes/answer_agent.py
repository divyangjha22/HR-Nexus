from app.core.llm_factory import get_llm
from app.agents.state import SynthesisState
from app.agents.prompts.synthesizer import (
    GENERATE_FROM_KB_PROMPT,
    GENERATE_FROM_WEB_PROMPT,
    DIRECT_ANSWER_PROMPT,
    INSUFFICIENT_EVIDENCE_MESSAGE,
)
from app.agents.tools.hr_tools import extract_kb_citations, append_trace

def generate_from_kb(state: SynthesisState) -> dict:
    docs = state.get("kb_docs", [])
    context = "\n\n".join(
        f"[Source: {d.metadata.get('source', 'unknown')}]\n{d.page_content}" for d in docs
    )
    answer = get_llm(role="synthesizer", temperature=0.0).invoke(
        GENERATE_FROM_KB_PROMPT.format(question=state["question"], context=context)
    ).content
    return {
        "answer": answer,
        "source_used": "private_kb",
        "citations": extract_kb_citations(docs),
        "trace": append_trace(state.get("trace"), "Answer Agent → PRIVATE KB"),
    }


def generate_from_web(state: SynthesisState) -> dict:
    answer = get_llm(role="synthesizer", temperature=0.0).invoke(
        GENERATE_FROM_WEB_PROMPT.format(
            question=state["question"],
            web_results=state.get("web_results", ""),
        )
    ).content
    return {
        "answer": answer,
        "source_used": "web_search",
        "trace": append_trace(state.get("trace"), "Answer Agent → WEB SEARCH"),
    }


def direct_answer(state: SynthesisState) -> dict:
    answer = get_llm(role="synthesizer", temperature=0.0).invoke(
        DIRECT_ANSWER_PROMPT.format(question=state["question"])
    ).content
    return {
        "answer": answer,
        "source_used": "direct",
        "trace": append_trace(state.get("trace"), "Answer Agent → DIRECT"),
    }


def insufficient(state: SynthesisState) -> dict:
    return {
        "answer": INSUFFICIENT_EVIDENCE_MESSAGE,
        "source_used": "insufficient_evidence",
        "trace": append_trace(state.get("trace"), "Answer Agent → INSUFFICIENT EVIDENCE"),
    }