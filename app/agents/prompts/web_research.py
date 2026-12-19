GRADE_WEB_PROMPT = """
Question: {question}
Web evidence:
{web_results}

Return "good" if the evidence is sufficient and directly relevant; otherwise "weak".
Respond with JSON containing the key "grade" set to either "good" or "weak".
""".strip()
