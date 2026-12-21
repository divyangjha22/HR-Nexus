import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from app.core.config import get_settings

settings = get_settings()


def _connect() -> sqlite3.Connection:
    db_path = Path(settings.audit_db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(db_path), timeout=10)
    con.row_factory = sqlite3.Row
    return con


def init_db() -> None:
    with closing(_connect()) as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS query_audit (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                request_id TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                question TEXT NOT NULL,
                source_used TEXT NOT NULL,
                trace_json TEXT NOT NULL,
                total_tokens INTEGER DEFAULT 0,
                total_cost_usd REAL DEFAULT 0.0,
                latency_ms REAL DEFAULT 0.0,
                llm_calls INTEGER DEFAULT 0,
                pii_detected TEXT DEFAULT '',
                guardrail_status TEXT DEFAULT 'passed'
            )"""
        )
        existing_cols = {row[1] for row in con.execute("PRAGMA table_info(query_audit)").fetchall()}
        migrations = {
            "request_id": "TEXT DEFAULT ''",
            "total_tokens": "INTEGER DEFAULT 0",
            "total_cost_usd": "REAL DEFAULT 0.0",
            "latency_ms": "REAL DEFAULT 0.0",
            "llm_calls": "INTEGER DEFAULT 0",
            "pii_detected": "TEXT DEFAULT ''",
            "guardrail_status": "TEXT DEFAULT 'passed'",
        }
        for col, col_def in migrations.items():
            if col not in existing_cols:
                con.execute(f"ALTER TABLE query_audit ADD COLUMN {col} {col_def}")
        con.commit()


def write_audit(
    question: str,
    source_used: str,
    trace: list[str],
    request_id: str = "",
    total_tokens: int = 0,
    total_cost_usd: float = 0.0,
    latency_ms: float = 0.0,
    llm_calls: int = 0,
    pii_detected: str = "",
    guardrail_status: str = "passed",
) -> None:
    with closing(_connect()) as con:
        con.execute(
            """INSERT INTO query_audit(
                request_id, created_at, question, source_used, trace_json,
                total_tokens, total_cost_usd, latency_ms, llm_calls,
                pii_detected, guardrail_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                request_id,
                datetime.now(timezone.utc).isoformat(),
                question,
                source_used,
                json.dumps(trace),
                total_tokens,
                total_cost_usd,
                latency_ms,
                llm_calls,
                pii_detected,
                guardrail_status,
            ),
        )
        con.commit()


def get_audit_logs(
    limit: int = 100,
    source: str | None = None,
    guardrail: str | None = None,
    search: str | None = None,
) -> list[dict]:
    clauses: list[str] = []
    params: list = []

    if source:
        clauses.append("source_used = ?")
        params.append(source)
    if guardrail:
        clauses.append("guardrail_status = ?")
        params.append(guardrail)
    if search:
        clauses.append("(question LIKE ? OR request_id LIKE ?)")
        like = f"%{search}%"
        params.extend([like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    safe_limit = max(1, min(int(limit), 500))
    params.append(safe_limit)

    with closing(_connect()) as con:
        rows = con.execute(
            f"""SELECT id, request_id, created_at, question, source_used, trace_json,
                       total_tokens, total_cost_usd, latency_ms, llm_calls,
                       pii_detected, guardrail_status
                FROM query_audit
                {where_sql}
                ORDER BY id DESC
                LIMIT ?""",
            params,
        ).fetchall()

    results = []
    for row in rows:
        try:
            trace = json.loads(row["trace_json"] or "[]")
        except json.JSONDecodeError:
            trace = []
        results.append(
            {
                "id": row["id"],
                "request_id": row["request_id"] or "",
                "created_at": row["created_at"],
                "question": row["question"],
                "source_used": row["source_used"],
                "trace": trace,
                "total_tokens": row["total_tokens"] or 0,
                "total_cost_usd": float(row["total_cost_usd"] or 0.0),
                "latency_ms": float(row["latency_ms"] or 0.0),
                "llm_calls": row["llm_calls"] or 0,
                "pii_detected": [p for p in (row["pii_detected"] or "").split(",") if p],
                "guardrail_status": row["guardrail_status"] or "passed",
            }
        )
    return results


def get_audit_summary() -> dict:
    with closing(_connect()) as con:
        totals = con.execute(
            """SELECT
                COUNT(*) AS total_queries,
                COALESCE(SUM(total_tokens), 0) AS total_tokens,
                COALESCE(SUM(total_cost_usd), 0.0) AS total_cost_usd,
                COALESCE(AVG(latency_ms), 0.0) AS avg_latency_ms,
                COALESCE(SUM(CASE WHEN guardrail_status = 'blocked_injection' THEN 1 ELSE 0 END), 0) AS blocked_count,
                COALESCE(SUM(CASE WHEN pii_detected != '' AND pii_detected IS NOT NULL THEN 1 ELSE 0 END), 0) AS pii_count
            FROM query_audit"""
        ).fetchone()

        sources = con.execute(
            "SELECT source_used, COUNT(*) AS count FROM query_audit GROUP BY source_used ORDER BY count DESC"
        ).fetchall()

    return {
        "total_queries": int(totals["total_queries"]),
        "total_tokens": int(totals["total_tokens"]),
        "total_cost_usd": round(float(totals["total_cost_usd"]), 6),
        "avg_latency_ms": round(float(totals["avg_latency_ms"]), 2),
        "blocked_count": int(totals["blocked_count"]),
        "pii_count": int(totals["pii_count"]),
        "source_breakdown": {row["source_used"]: int(row["count"]) for row in sources},
    }