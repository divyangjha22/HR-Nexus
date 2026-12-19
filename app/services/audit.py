import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from app.core.config import get_settings

settings = get_settings()


def _connect() -> sqlite3.Connection:
    db_path = Path(settings.audit_db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(str(db_path))


def init_db() -> None:
    with _connect() as con:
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
        # Lightweight migration for existing SQLite DBs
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
    with _connect() as con:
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