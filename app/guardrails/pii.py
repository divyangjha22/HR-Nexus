import re
from dataclasses import dataclass, field

# Compiled patterns for common enterprise/HR PII
_PII_PATTERNS: dict[str, re.Pattern] = {
    "EMAIL": re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    "PHONE": re.compile(r"(?<!\w)(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|\d{10})(?!\w)"),
    "SSN": re.compile(r"\b\d{3}-\d{2}-\d{4}\b"),
    "CREDIT_CARD": re.compile(r"\b(?:\d{4}[-\s]?){3}\d{4}\b"),
    "PAN_IN": re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b"),
    "AADHAAR_IN": re.compile(r"\b\d{4}\s\d{4}\s\d{4}\b"),
    "BANK_ACCOUNT": re.compile(r"\b(?:acct|account)\s*(?:no|num|number|#)?\s*[:\-]?\s*\d{8,18}\b", re.IGNORECASE),
}

@dataclass
class PIIResult:
    sanitized_text: str
    found_types: list[str] = field(default_factory=list)
    count: int = 0

    @property
    def has_pii(self) -> bool:
        return self.count > 0

def scan_and_redact_pii(text: str) -> PIIResult:
    if not text:
        return PIIResult(sanitized_text=text)

    sanitized = text
    found_types: list[str] = []
    total_matches = 0

    for label, pattern in _PII_PATTERNS.items():
        matches = pattern.findall(sanitized)
        if matches:
            found_types.append(label)
            total_matches += len(matches)
            sanitized = pattern.sub(f"[REDACTED_{label}]", sanitized)

    return PIIResult(sanitized_text=sanitized, found_types=found_types, count=total_matches)
