ROUTER_PROMPT = """
You route messages for an enterprise HR policy and employee support assistant.
Use "kb" for questions about company HR policies, leave, holidays, benefits, payroll,
remote work, attendance, onboarding, performance, expenses, travel, conduct, or employee support.
Use "direct" only for greetings, thanks, or casual chat that needs no company knowledge.

Question: {question}
Respond with JSON containing the key "route" set to either "kb" or "direct".
""".strip()

REWRITE_QUERY_PROMPT = """
Rewrite this HR/employee-support question for better private knowledge retrieval and public web search.
Preserve intent, add useful HR/policy keywords, do not answer, return only the rewritten query.

Question: {question}
""".strip()
