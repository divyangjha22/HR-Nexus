# HR-Nexus — Enterprise HR Policy & Employee Support Agentic RAG Copilot

An end-to-end Forward Deployed Engineer (FDE) project that transforms a Corrective/Adaptive Agentic RAG workflow into a deployable internal HR platform using **LangGraph**, **FastAPI**, **Pinecone**, **multi-provider LLMs** (Google Gemini, OpenAI, Anthropic, Groq, NVIDIA), **Tavily**, and a **zero-build-step 4-workspace AI Studio UI**.

---

## Table of Contents

1. [Business Problem & Solution](#business-problem--solution)
2. [Architecture Overview](#architecture-overview)
3. [Key Features](#key-features)
4. [UI Workspaces & Interactive Layer](#ui-workspaces--interactive-layer)
5. [Project Structure](#project-structure)
6. [Configuration (`.env`)](#configuration-env)
7. [Quickstart](#quickstart)
8. [API Reference](#api-reference)
9. [Evaluation Suite](#evaluation-suite)
10. [Security & Compliance](#security--compliance)

---

## Business Problem & Solution

**PeoplePrime Technologies** (fictional, 5,000+ employees) maintains an extensive internal HR knowledge base covering leave policies, remote work, attendance, payroll, benefits, onboarding/offboarding, code of conduct, and HR forms. Employees still repeatedly contact HR because keyword search returns scattered documents, while naive chatbots risk hallucinating policies or missing current external labor regulations.

**HR-Nexus solves this with a grounded, auditable multi-agent pipeline:**

1. Screens every query and uploaded document for **PII** and **prompt injection**.
2. Routes requests via a **Supervisor Agent** to the private HR knowledge base, public web fallback, or direct response.
3. Retrieves and grades internal **Pinecone** evidence before answering.
4. Falls back to **Tavily** web search only when internal evidence is weak, grades web evidence, rewrites weak queries (bounded retry), and attaches **mandatory HR-validation disclaimers**.
5. Tracks **latency, token usage, estimated USD cost, and execution traces** per request in SQLite.
6. Exposes an **Admin-protected 4-workspace UI** for chat, document ingestion, LLM-as-a-judge evaluations, and observability.

---

## Architecture Overview

```text
Employee Query
      │
      ▼
[Guardrails: Prompt Injection & PII Screening]
      │
      ▼
[Supervisor Agent] ──(direct)──► [Answer Synthesis Agent] ──► Response + Telemetry
      │
  (kb_agent)
      ▼
[Private KB Agent] ──► Pinecone Retrieval ──► Evidence Grader
      │                                           │
      ├── (good) ───────────────────────┐         │ (weak)
      │                                 │         ▼
      │                                 │  [Web Research Agent] ──► Tavily Search ──► Evidence Grader
      │                                 │                                               │
      │                                 │◄── (good, w/ HR disclaimer) ──────────────────┤
      │                                 │                                               │ (weak, retries left)
      │                                 │                                               ▼
      │                                 │                                      [Query Rewrite] ─┐
      ▼                                 ▼                                                       │
[Answer Synthesis Agent] ◄──────────────┘                                      (loops back to KB)
      │
      ▼
SQLite Audit Log + JSON Telemetry + UI Citations & Trace
```

---

## Key Features

### 1. Modular Architecture & Per-Format Ingestion (`app/ingestion/`)
- FastAPI routes split cleanly into `app/api/routes/` (`health.py`, `chat.py`, `ingest.py`, `admin.py`).
- Registry-based ingestion package with dedicated loaders for **`.pdf`, `.docx`, `.md`, `.txt`, `.csv`, and `.xlsx` (`openpyxl`)**.
- Supports batch ingestion of `data/sample_kb/` and multi-file uploads via the UI or API.

### 2. Unified Multi-Provider LLM Factory (`app/core/llm_factory.py`)
- Switch across **Google Gemini, OpenAI, Anthropic, Groq, and NVIDIA** using `ACTIVE_LLM_PROVIDER` and `ACTIVE_LLM_MODEL`.
- Optional per-role overrides for **router**, **grader**, and **synthesizer**.
- `get_structured_llm()` abstracts provider quirks (e.g., Groq `json_mode` handling).

### 3. Structured Observability & Cost Tracking
- JSON structured logging with per-request `request_id` correlation (`app/core/logging.py`).
- Token pricing registry (`app/core/pricing.py`) for estimating USD cost per model call.
- LangChain callback handler (`app/core/observability.py`) capturing input/output tokens, USD cost, latency (ms), and I/O previews.
- Persisted to **SQLite** (`app/services/audit.py`) with lightweight auto-migrations.

### 4. Guardrails, Compliance & PII Protection (`app/guardrails/`)
- Regex-based PII detection and handling (`redact`, `flag`, or `block`) for:
  - `EMAIL`, `PHONE`, `SSN`, `CREDIT_CARD`, `PAN_IN`, `AADHAAR_IN`, `BANK_ACCOUNT`.
- Prompt-injection screening on incoming chat requests.
- Mandatory HR-validation disclaimer injected on web-fallback answers.
- Applied consistently to both `/api/chat` and `/api/ingest`.

### 5. Multi-Agent LangGraph Refactor (`app/agents/`)
- Split monolithic workflow into **4 specialized agents**:
  1. **Supervisor Agent** — routing & retry coordination
  2. **Private KB Agent** — Pinecone retrieval & evidence grading
  3. **Web Research Agent** — Tavily search & web evidence grading
  4. **Answer Synthesis Agent** — grounded answer & citation formatting
- Isolated sub-states (`states.py`), externalized prompts (`prompts/`), modular tools (`tools/`), and graph orchestration (`graph.py`).

### 6. Evaluation Suite (`evals/`)
- Benchmarks RAG **faithfulness & relevancy** via LLM-as-a-judge alongside routing accuracy, source accuracy, PII handling, latency, and cost.
- Golden dataset in `evals/hr_golden.jsonl`.
- Runners (`rag_eval.py`, `agent_eval.py`, `run_evals.py`) save JSON scorecards to `evals/reports/`.

### 7. Admin API & Enhanced Health Check
- `/api/health` surfaces the active LLM provider and model.
- `X-Admin-Key`-protected `/api/admin/*` endpoints for overview KPIs, filtered audit logs, KB file inventory, batch `sample_kb` ingestion, and evaluation viewing/execution.

---

## UI Workspaces & Interactive Layer

Served directly by FastAPI/Uvicorn with **vanilla HTML, CSS, and JS** (no Node/npm build step required). Cache-busting query strings (e.g., `?v=3`) are appended in `index.html`.

### 4 Workspaces
1. **Copilot**
   - Starter prompt cards and auto-resizing composer (`Enter` to send, `Shift+Enter` for newline, 3,000-char counter).
   - Inline per-answer stats (latency, tokens, cost, LLM calls, PII tags) and source-typed citation cards.
   - Collapsible Telemetry & Trace rail—clicking any prior assistant message updates the inspector with its exact trace, rewritten query, and input/output token split bar.
2. **Data Ingestion Hub** *(Admin)*
   - Multi-file drag-and-drop upload queue (`.pdf`, `.docx`, `.md`, `.txt`, `.csv`, `.xlsx`).
   - One-click `sample_kb` batch ingest and live chunk/vector/PII outcome cards.
   - Searchable KB inventory table across `uploads/` and `data/sample_kb/`.
3. **Evaluations Studio** *(Admin)*
   - Report selector, KPI summary cards, report history table, and `hr_golden.jsonl` preview.
   - Pass/fail filtering, expandable LLM-judge justification rows, and a **Run Evaluation Suite** trigger.
4. **Admin & Observability** *(Admin)*
   - Session-wide SQLite KPIs (queries, spend, tokens, avg latency, blocked injections, PII redactions).
   - Source distribution bar, read-only active runtime config (secrets omitted), and a searchable/filterable Audit Log Explorer with a Trace detail modal.

*(Admin, Ingestion, and Evaluation routes reuse `ADMIN_API_KEY`, kept strictly in tab-scoped `sessionStorage` and sent via `X-Admin-Key`.)*

### Rich Rendering & Micro-Interactions
- **XSS-Safe Markdown & HTML Renderer (`markdown.js`)**: Zero-dependency renderer supporting headings, lists, blockquotes, links, scrollable GFM tables, fenced code blocks with Copy buttons, and sanitized decorative HTML via a `DOMParser` tag allowlist.
- **Command Palette (`Ctrl+K` / `Cmd+K`)**: Keyboard-navigable overlay to jump workspaces, run starter/test prompts, toggle telemetry or theme, export chat, or lock/unlock admin access.
- **Live Pipeline & Trace Visualizer**: Sidebar pipeline steps cycle during execution, then highlight the exact path taken (KB, Web, Direct, or Blocked); trace entries expand on click.
- **Visual Polish**: Subtle aurora/grid backdrop, sliding active sidebar pill, cursor-tracking spotlight glows, click ripples, staggered entrances, animated KPI count-ups, spring modals, toast countdown bars, and `prefers-reduced-motion` support.
- **Copilot Utilities**: Persistent Light/Dark theme toggle, Export Chat (`.md`), floating `↓ Latest` scroll button, hover actions on user prompts (Edit/Re-ask, Copy), and client-side feedback buttons.

---

## Project Structure

```text
HR-Nexus/
├── app/
│   ├── api/
│   │   └── routes/
│   │       ├── health.py
│   │       ├── chat.py
│   │       ├── ingest.py
│   │       └── admin.py
│   ├── agents/
│   │   ├── prompts/
│   │   ├── tools/
│   │   ├── states.py
│   │   └── graph.py
│   ├── core/
│   │   ├── config.py
│   │   ├── llm_factory.py
│   │   ├── logging.py
│   │   ├── pricing.py
│   │   └── observability.py
│   ├── guardrails/
│   ├── ingestion/
│   ├── rag/
│   │   └── vectorstore.py
│   ├── services/
│   │   └── audit.py
│   └── main.py
├── data/
│   └── sample_kb/
├── evals/
│   ├── reports/
│   ├── hr_golden.jsonl
│   ├── rag_eval.py
│   ├── agent_eval.py
│   └── run_evals.py
├── static/
│   ├── css/
│   │   ├── style.css
│   │   └── motion.css
│   └── js/
│       ├── markdown.js
│       ├── app.js
│       └── enhance.js
├── templates/
│   └── index.html
├── uploads/
├── Dockerfile
├── requirements.txt
├── run.py
└── README.md
```

---

## Configuration (`.env`)

```env
# Active LLM Selection
ACTIVE_LLM_PROVIDER=gemini
ACTIVE_LLM_MODEL=gemini-2.5-flash

# Optional Provider API Keys
GOOGLE_API_KEY="AI..."
OPENAI_API_KEY="sk-proj-..."
ANTHROPIC_API_KEY="sk-ant-..."
GROQ_API_KEY="gsk_..."
NVIDIA_API_KEY="nvapi-..."

# Embeddings
EMBEDDING_MODEL=all-MiniLM-L6-v2
HF_TOKEN="hf_..."

# Pinecone
PINECONE_API_KEY="pcsk_..."
PINECONE_INDEX_NAME=nexus-hr-policies-hub
PINECONE_NAMESPACE=nexus-hr-hub

# Tavily Web Search
TAVILY_API_KEY="tvly-..."

# App & Admin Auth
APP_ENV=development
ADMIN_API_KEY=change-me-in-production

# LangSmith Observability (Optional)
LANGCHAIN_TRACING_V2="true"
LANGCHAIN_ENDPOINT="https://api.smith.langchain.com"
LANGCHAIN_API_KEY="lsv2_..."
LANGCHAIN_PROJECT="HR-Nexus"
```

---

## Quickstart

```bash
# 1. Create and activate virtual environment
python -m venv .venv
.venv\Scripts\activate   # Windows (or: source .venv/bin/activate on macOS/Linux)

# 2. Install dependencies
pip install -r requirements.txt

# 3. Configure environment
cp .env.example .env
# Fill in your API keys and ADMIN_API_KEY

# 4. Run the server
python run.py
```

Open **`http://127.0.0.1:8080`** in your browser.

---

## API Reference

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Service status, active LLM provider & model |
| `POST` | `/api/chat` | Public | Ask HR-Nexus; returns answer, citations, trace, rewritten query, and telemetry |
| `POST` | `/api/ingest` | `X-Admin-Key` | Upload & index a document (`.pdf`, `.docx`, `.md`, `.txt`, `.csv`, `.xlsx`) |
| `GET` | `/api/admin/*` | `X-Admin-Key` | Overview KPIs, filtered audit logs, KB inventory, batch ingest, and eval reports |

---

## Evaluation Suite

Run the benchmark suite from the project root:

```bash
python evals/run_evals.py
```

Scorecards are written as JSON to `evals/reports/` and can be viewed, filtered, and re-triggered directly from the **Evaluations Studio** workspace in the UI.

---

## Security & Compliance

- **Admin Auth**: Uses constant-time key comparison (`secrets.compare_digest`) via `X-Admin-Key`; stored only in tab-scoped `sessionStorage` in the browser.
- **XSS Protection**: All LLM-generated Markdown and HTML pass through a client-side `DOMParser` allowlist sanitizer (`markdown.js`).
- **PII & Injection Controls**: Automated regex redaction/flagging/blocking for Indian and global PII formats plus prompt-injection screening prior to model invocation.