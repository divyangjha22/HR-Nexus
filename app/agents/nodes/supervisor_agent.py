from app.core.llm_factory import get_llm, get_structured_llm
from app.agents.state import SupervisorState, RouteDecision
from app.agents.prompts.supervisor import ROUTER_PROMPT, REWRITE_QUERY_PROMPT
from app.agents.tools.hr_tools import append_trace

def route_question(state: SupervisorState) -> dict:
    router = get_structured_llm(RouteDecision, role="router")
    decision = router.invoke(ROUTER_PROMPT.format(question=state["question"]))
    return {
        "route": decision.route,
        "source_used": decision.route,
        "trace": append_trace(state.get("trace"), f"Supervisor Agent → {decision.route.upper()}"),
    }


def rewrite_query(state: SupervisorState) -> dict:
    rewritten = get_llm(role="router", temperature=0.0).invoke(
        REWRITE_QUERY_PROMPT.format(question=state["question"])
    ).content.strip()
    return {
        "current_query": rewritten,
        "retry_count": state.get("retry_count", 0) + 1,
        "trace": append_trace(state.get("trace"), f"Supervisor Rewrite → {rewritten}"),
    }
