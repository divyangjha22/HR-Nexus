import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE_DIR))

from app.core.config import get_settings
from app.core.observability import start_request_metrics
from app.guardrails import check_input_compliance, scan_and_redact_pii, validate_and_format_output
from app.agents.graph import ask
from evals.agent_eval import evaluate_agent_case
from evals.rag_eval import evaluate_rag


def run_suite(dataset_path: Path) -> None:
    settings = get_settings()
    cases = [json.loads(line) for line in dataset_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    results = []

    print(f"\nRunning {len(cases)} eval cases | Provider: {settings.active_llm_provider} | Model: {settings.active_llm_model}\n")

    for case in cases:
        metrics = start_request_metrics()
        start = time.perf_counter()

        question = case["question"]
        compliance = check_input_compliance(question)

        if not compliance.allowed:
            result = {"source_used": "guardrail_blocked", "route": "blocked", "answer": compliance.reason, "kb_docs": [], "web_results": ""}
            pii_detected = []
        else:
            pii = scan_and_redact_pii(question)
            pii_detected = pii.found_types
            result = ask(pii.sanitized_text)
            result["answer"] = validate_and_format_output(
                result.get("answer", ""), result.get("source_used", ""), result.get("citations", [])
            )

        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        agent_scores = evaluate_agent_case(case, result, pii_detected, latency_ms, metrics.total_cost_usd)

        # Build evidence text for RAG judge
        if result.get("source_used") == "private_kb":
            evidence = "\n\n".join(d.page_content for d in result.get("kb_docs", []))
        elif result.get("source_used") == "web_search":
            evidence = result.get("web_results", "")
        else:
            evidence = ""

        rag_scores = evaluate_rag(question, evidence, result.get("answer", ""))
        row = {**agent_scores, **rag_scores}
        results.append(row)

        status = "PASS" if (row["source_match"] and row["route_match"] and row["pii_match"]) else "FAIL"
        print(
            f"[{status}] {row['id']:<18} | src={row['actual_source']:<18} | "
            f"faith={row['faithfulness']} | rel={row['relevancy']} | "
            f"{row['latency_ms']}ms | ${row['cost_usd']:.6f}"
        )

    # Aggregate summary
    n = len(results) or 1
    faith_vals = [r["faithfulness"] for r in results if r["faithfulness"] is not None]
    rel_vals = [r["relevancy"] for r in results if r["relevancy"] is not None]

    summary = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "provider": settings.active_llm_provider,
        "model": settings.active_llm_model,
        "total_cases": len(results),
        "source_accuracy": round(sum(r["source_match"] for r in results) / n, 2),
        "route_accuracy": round(sum(r["route_match"] for r in results) / n, 2),
        "pii_accuracy": round(sum(r["pii_match"] for r in results) / n, 2),
        "avg_faithfulness": round(sum(faith_vals) / len(faith_vals), 2) if faith_vals else None,
        "avg_relevancy": round(sum(rel_vals) / len(rel_vals), 2) if rel_vals else None,
        "avg_latency_ms": round(sum(r["latency_ms"] for r in results) / n, 2),
        "total_cost_usd": round(sum(r["cost_usd"] for r in results), 6),
    }

    report_dir = BASE_DIR / "evals" / "reports"
    report_dir.mkdir(parents=True, exist_ok=True)
    report_path = report_dir / f"eval_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
    report_path.write_text(json.dumps({"summary": summary, "cases": results}, indent=2), encoding="utf-8")

    print("\n--- Summary ---")
    print(json.dumps(summary, indent=2))
    print(f"\nReport saved to: {report_path}")


if __name__ == "__main__":
    run_suite(BASE_DIR / "evals" / "datasets" / "hr_golden.jsonl")