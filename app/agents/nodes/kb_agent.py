from app.core.llm_factory import get_structured_llm
from app.agents.state import KBState, EvidenceGrade
from app.agents.prompts.kb_research import GRADE_KB_PROMPT
from app.agents.tools.kb_tools import kb_search_tool
from app.agents.tools.hr_tools import extract_kb_citations, append_trace

def retrieve_kb(state: KBState) -> dict:
    docs = kb_search_tool(state["current_query"])
    citations = extract_kb_citations(docs)
    return {
        "kb_docs": docs,
        "citations": citations,
        "trace": append_trace(state.get("trace"), f"KB Agent retrieval → {len(docs)} chunks"),
    }

def grade_kb(state: KBState) -> dict:
    grader = get_structured_llm(EvidenceGrade, role="grader")
    context = "\n\n".join(
        f"Source: {d.metadata.get('source', 'unknown')}\n{d.page_content}"
        for d in state.get("kb_docs", [])
    )
    grade = grader.invoke(GRADE_KB_PROMPT.format(question=state["question"], context=context))
    return {
        "kb_grade": grade.grade,
        "trace": append_trace(state.get("trace"), f"KB Agent grade → {grade.grade.upper()}"),
    }
