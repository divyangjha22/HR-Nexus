from typing import Literal
from langgraph.graph import StateGraph, START, END
from app.core.config import get_settings
from app.agents.state import GraphState
from app.agents.nodes.supervisor_agent import route_question, rewrite_query
from app.agents.nodes.kb_agent import retrieve_kb, grade_kb
from app.agents.nodes.web_agent import search_web, grade_web
from app.agents.nodes.answer_agent import (
    generate_from_kb,
    generate_from_web,
    direct_answer,
    insufficient,
)

settings = get_settings()


def _after_router(state: GraphState) -> Literal["retrieve_kb", "direct_answer"]:
    return "retrieve_kb" if state["route"] == "kb" else "direct_answer"


def _after_kb(state: GraphState) -> Literal["generate_from_kb", "search_web"]:
    return "generate_from_kb" if state["kb_grade"] == "good" else "search_web"


def _after_web(state: GraphState) -> Literal["generate_from_web", "rewrite_query", "insufficient"]:
    if state["web_grade"] == "good":
        return "generate_from_web"
    if state["retry_count"] < settings.max_retries:
        return "rewrite_query"
    return "insufficient"


def build_graph():
    graph = StateGraph(GraphState)

    graph.add_node("route_question", route_question)
    graph.add_node("retrieve_kb", retrieve_kb)
    graph.add_node("grade_kb", grade_kb)
    graph.add_node("search_web", search_web)
    graph.add_node("grade_web", grade_web)
    graph.add_node("rewrite_query", rewrite_query)
    graph.add_node("generate_from_kb", generate_from_kb)
    graph.add_node("generate_from_web", generate_from_web)
    graph.add_node("direct_answer", direct_answer)
    graph.add_node("insufficient", insufficient)

    graph.add_edge(START, "route_question")
    graph.add_conditional_edges(
        "route_question",
        _after_router,
        {"retrieve_kb": "retrieve_kb", "direct_answer": "direct_answer"},
    )
    graph.add_edge("retrieve_kb", "grade_kb")
    graph.add_conditional_edges(
        "grade_kb",
        _after_kb,
        {"generate_from_kb": "generate_from_kb", "search_web": "search_web"},
    )
    graph.add_edge("search_web", "grade_web")
    graph.add_conditional_edges(
        "grade_web",
        _after_web,
        {
            "generate_from_web": "generate_from_web",
            "rewrite_query": "rewrite_query",
            "insufficient": "insufficient",
        },
    )
    graph.add_edge("rewrite_query", "retrieve_kb")
    graph.add_edge("generate_from_kb", END)
    graph.add_edge("generate_from_web", END)
    graph.add_edge("direct_answer", END)
    graph.add_edge("insufficient", END)

    return graph.compile()


agent_graph = build_graph()


def ask(question: str) -> dict:
    initial: GraphState = {
        "question": question,
        "current_query": question,
        "route": "",
        "kb_docs": [],
        "kb_grade": "",
        "web_results": "",
        "web_grade": "",
        "source_used": "",
        "retry_count": 0,
        "answer": "",
        "citations": [],
        "trace": [],
    }
    return agent_graph.invoke(initial)