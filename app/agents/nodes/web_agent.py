from app.core.llm_factory import get_structured_llm
from app.agents.state import WebState, EvidenceGrade
from app.agents.prompts.web_research import GRADE_WEB_PROMPT
from app.agents.tools.web_tools import tavily_search_tool
from app.agents.tools.hr_tools import append_trace

def search_web(state: WebState) -> dict:
    web_results, citations = tavily_search_tool(state["current_query"])
    return {
        "web_results": web_results,
        "citations": citations,
        "source_used": "web",
        "trace": append_trace(state.get("trace"), "Web Agent fallback → Tavily search"),
    }


def grade_web(state: WebState) -> dict:
    grader = get_structured_llm(EvidenceGrade, role="grader")
    grade = grader.invoke(
        GRADE_WEB_PROMPT.format(question=state["question"], web_results=state.get("web_results", ""))
    )
    return {
        "web_grade": grade.grade,
        "trace": append_trace(state.get("trace"), f"Web Agent grade → {grade.grade.upper()}"),
    }
