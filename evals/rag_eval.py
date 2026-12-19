from pydantic import BaseModel, Field
from app.core.llm_factory import get_structured_llm

class RAGScore(BaseModel):
    faithfulness: int = Field(ge=1, le=5, description="1=hallucinated/unsupported, 5=fully grounded in context")
    relevancy: int = Field(ge=1, le=5, description="1=off-topic, 5=directly and completely answers the question")
    reason: str = Field(description="Brief one-sentence justification")

_JUDGE_PROMPT = """
    You are an objective RAG evaluator for an enterprise HR policy assistant.
    Evaluate the answer strictly against the question and retrieved evidence.

    Question: {question}
    Evidence:
    {evidence}

    Answer:
    {answer}

    Return JSON with:
    - "faithfulness": integer 1-5 (5 = every factual claim is supported by the evidence)
    - "relevancy": integer 1-5 (5 = directly and clearly answers the question)
    - "reason": brief one-sentence explanation
    """.strip()

def evaluate_rag(question: str, evidence: str, answer: str) -> dict:
    if not evidence.strip():
        return {"faithfulness": None, "relevancy": None, "reason": "No retrieval evidence used"}

    judge = get_structured_llm(RAGScore, role="grader")
    score: RAGScore = judge.invoke(
        _JUDGE_PROMPT.format(
            question=question,
            evidence=evidence[:4000],
            answer=answer,
        )
    )
    return {
        "faithfulness": round(score.faithfulness / 5.0, 2),
        "relevancy": round(score.relevancy / 5.0, 2),
        "reason": score.reason,
    }
