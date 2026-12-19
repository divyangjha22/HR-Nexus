GRADE_KB_PROMPT = """
You grade evidence for an enterprise HR policy and employee support assistant.
Question: {question}
Private company HR KB evidence:
{context}

Return "good" only if the evidence is sufficient to answer confidently and specifically.
Otherwise return "weak".
Respond with JSON containing the key "grade" set to either "good" or "weak".
""".strip()
