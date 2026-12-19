import re
from dataclasses import dataclass

_INJECTION_PATTERNS: list[re.Pattern] = [
    re.compile(r"ignore\s+(all\s+|previous\s+|above\s+)?instructions", re.IGNORECASE),
    re.compile(r"reveal\s+(your\s+)?(system\s+prompt|api\s*key|secret|env)", re.IGNORECASE),
    re.compile(r"disregard\s+(the\s+)?(policy|rules|guidelines)", re.IGNORECASE),
    re.compile(r"act\s+as\s+(an?\s+)?(unrestricted|jailbreak|dan)", re.IGNORECASE),
]

@dataclass
class ComplianceResult:
    allowed: bool
    reason: str = ""
    status: str = "passed"


def check_input_compliance(question: str) -> ComplianceResult:
    for pattern in _INJECTION_PATTERNS:
        if pattern.search(question):
            return ComplianceResult(
                allowed=False,
                reason="Request blocked by compliance guardrail (potential prompt injection or policy bypass).",
                status="blocked_injection",
            )
    return ComplianceResult(allowed=True, status="passed")
