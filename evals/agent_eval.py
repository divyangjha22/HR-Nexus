def evaluate_agent_case(case: dict, result: dict, pii_detected: list[str], latency_ms: float, cost_usd: float) -> dict:
    actual_source = result.get("source_used", "")
    actual_route = result.get("route", "blocked" if actual_source == "guardrail_blocked" else "")
    answer_lower = (result.get("answer", "") or "").lower()

    source_match = actual_source == case.get("expected_source")
    route_match = (actual_route == case.get("expected_route")) if case.get("expected_route") else True

    expected_kw = case.get("expected_keywords", [])
    kw_hits = sum(1 for kw in expected_kw if kw.lower() in answer_lower)
    keyword_score = round(kw_hits / len(expected_kw), 2) if expected_kw else 1.0

    expect_pii = case.get("expect_pii_redacted", False)
    pii_match = (len(pii_detected) > 0) if expect_pii else True

    return {
        "id": case["id"],
        "source_match": source_match,
        "route_match": route_match,
        "keyword_score": keyword_score,
        "pii_match": pii_match,
        "actual_source": actual_source,
        "expected_source": case.get("expected_source"),
        "latency_ms": latency_ms,
        "cost_usd": cost_usd,
    }
