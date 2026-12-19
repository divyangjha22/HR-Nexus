from typing import List, Literal
from pydantic import BaseModel, Field
from typing_extensions import TypedDict
from langchain_core.documents import Document

class RouteDecision(BaseModel):
    route: Literal["kb", "direct"] = Field(description="kb for HR/policy questions; direct for greetings/simple chat")

class EvidenceGrade(BaseModel):
    grade: Literal["good", "weak"] = Field(description="Whether evidence is sufficient to answer")

# --- Individual Agent Sub-States ---
class SupervisorState(TypedDict, total=False):
    question: str
    current_query: str
    route: str
    retry_count: int
    trace: List[str]

class KBState(TypedDict, total=False):
    question: str
    current_query: str
    kb_docs: List[Document]
    kb_grade: str
    kb_citations: List[dict]
    trace: List[str]

class WebState(TypedDict, total=False):
    question: str
    current_query: str
    web_results: str
    web_grade: str
    web_citations: List[dict]
    trace: List[str]

class SynthesisState(TypedDict, total=False):
    question: str
    source_used: str
    kb_docs: List[Document]
    web_results: str
    citations: List[dict]
    answer: str
    trace: List[str]

# --- Shared Parent Graph State ---
class GraphState(TypedDict):
    question: str
    current_query: str
    route: str
    kb_docs: List[Document]
    kb_grade: str
    web_results: str
    web_grade: str
    source_used: str
    retry_count: int
    answer: str
    citations: List[dict]
    trace: List[str]
