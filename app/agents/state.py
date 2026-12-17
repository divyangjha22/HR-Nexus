from typing import List, Literal
from pydantic import BaseModel, Field
from typing_extensions import TypedDict
from langchain_core.documents import Document

class RouteDecision(BaseModel):
    route: Literal["kb", "direct"] = Field(description="kb for HR/policy questions; direct for greetings/simple chat")

class EvidenceGrade(BaseModel):
    grade: Literal["good", "weak"] = Field(description="Whether evidence is sufficient to answer")

class AgentState(TypedDict):
    answer: str
    question: str
    kb_grade: str
    web_grade: str
    source_used: str
    retry_count: int
    trace: List[str]
    web_results: str
    current_query: str
    citations: List[dict]
    kb_docs: List[Document]
