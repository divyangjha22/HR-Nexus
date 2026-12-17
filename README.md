# HR-Nexus - Enterprise HR Policy & Employee Support Agentic RAG Copilot

An end-to-end Forward Deployed Engineer (FDE) project that converts an Agentic RAG workflow into a deployable internal HR product using LangGraph, FastAPI, Pinecone, Gemini/Groq/OpenAI, Tavily, HTML, CSS, and JavaScript.

## 1. Business Problem

### Problem:
PeoplePrime Technologies (fictional) with 5000+ employees has a large internal HR knowledge base containing leave policies, remote-work guidelines, attendance rules, payroll information,  employee benefits, onboarding and offboarding procedures, code-of-conduct guidelines, employee-record policies, and HR forms. 

Although this information already exists, employees still contact HR repeatedly because they cannot quickly identify the correct document or understand which
policy applies to their situation.

Traditional keyword search often returns multiple documents rather than one clear answer. A normal chatbot introduces another risk: it may confidently generate an answer even when reliable company evidence is unavailable. Some employee questions may also depend on current public information that has not yet been added to the private HR knowledge base.

### The core business challenge:
Employees need fast HR answers, while the company needs those answers to be grounded, trustworthy, transparent, and based on approved private company knowledge whenever possible.

### Why Simple RAG Is Not Enough

| Simple RAG | Problem in the real world |
|---|---|
| Question -> Retrieve -> Generate | Retrieved chunks may be weak, outdated, or unrelated, but the model may still generate an HR answer. |
| Uses only the private KB | It cannot answer well when required information is missing or when current public information is needed. |
| No evidence decision | The application does not decide whether the retrieved HR evidence is strong enough before answering. |

### Example
An employee asks:

> “How many annual leave days do employees receive?”

The answer exists in the private company HR knowledge base, so the system should answer from internal policy without searching the public internet.

Another employee asks:

> “What are the latest public holiday rules in Bangladesh?”

The internal KB may not contain current public information. The system should recognize weak private evidence, use external search, grade the evidence, and clearly identify the answer as external information requiring HR validation.

### Business Goal
Build a secure HR Policy Copilot that:

1. Searches trusted private HR knowledge first.
2. Checks whether retrieved evidence is sufficient.
3. Uses web search only when private knowledge is insufficient.
4. Rewrites weak queries and retries.
5. Generates grounded answers.
6. Shows the LangGraph decision path for transparency and debugging.
7. Lets authorized HR staff add new company documents.

## 2. Solution

Build an **Enterprise HR Policy & Employee Support Agentic RAG Copilot**. The system searches the trusted private HR knowledge base first, evaluates the retrieved evidence, and only generates a company-policy answer when the evidence is strong. If internal evidence is weak, LangGraph can route the request to Tavily web search. The web evidence is graded as well; if it remains insufficient, the system rewrites the query and retries rather than blindly answering.

| Step | Process |
|---|---|
| 1 | Employee asks an HR-related question |
| 2 | LangGraph routes the request |
| 3 | Retrieve relevant chunks from the private Pinecone HR knowledge base |
| 4 | Grade whether the private evidence is strong enough |
| 5A | GOOD -> Generate a grounded answer from company HR knowledge |
| 5B | WEAK -> Search the web using Tavily |
| 6 | Grade the web evidence |
| 7 | If needed, rewrite the query and retry |
| 8 | Return the answer, sources, and decision trace |

## 3. Simple Architecture

```
Employee / HR User
        ↓
Frontend / Web UI
        ↓ 
     FastAPI
        ↓
LangGraph Agentic RAG Controller
        ↓
 ┌───────────────┬────────────────┐
 ↓               ↓
Private HR KB    Tavily Web Search
Pinecone         (fallback only)
 └───────┬───────┘
         ↓
OpenAI LLM Grounded Answer
```

## 4. Agentic RAG Workflow

```
Question
   ↓
[1] Route Question
   ├── Greeting / simple chat ─────────→ Direct Answer
   │
   └── HR / policy question
                ↓
[2] Retrieve from Private Pinecone KB
                ↓
[3] Grade Private Evidence
       ┌────────┴────────┐
       │                 │
     GOOD               WEAK
       │                 │
       ▼                 ▼
Generate from KB   [4] Tavily Web Search
                         ↓
                  [5] Grade Web Evidence
                    ┌────┴─────┐
                    │          │
                  GOOD        WEAK
                    │          │
                    ▼          ▼
              Generate Web  [6] Rewrite Query
                               ↓
                         Retry Private KB
                               ↓
                        Max retry reached?
                               ↓
                    Insufficient Evidence
```

## 5. Proposed Product Components

- **LangGraph:** Agentic decision workflow.
- **Pinecone:** Private embedded HR knowledge.
- **HuggingFace embeddings:** Vector representations for documents and queries.
- **Groq/OpenAI/Gemini LLM:** Routing, grading, query rewriting, and grounded generation.
- **Tavily:** Controlled web fallback when private evidence is insufficient.
- **FastAPI:** Production backend APIs.
- **HTML/CSS/JavaScript:** Employee-facing HR assistant interface and workflow trace.
- **SQLite:** Audit logging for debugging and transparency.
- **Document ingestion:** Authorized HR staff can add PDF, TXT, Markdown, and DOCX knowledge.
- **Docker:** Packages the application and its runtime consistently for deployment.
- **DigitalOcean Cloud:** Hosts the containerized production application.

## 6. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Agent workflow | LangGraph | Stateful routing and conditional decisions |
| LLM | OpenAI/Groq/Gemini | Routing, grading, rewriting, answer generation |
| Embeddings | Sentence Transformer `all-MiniLM-L6-v2` | Vector embeddings |
| Vector DB | Pinecone | Private enterprise HR knowledge base |
| External search | Tavily | Fallback when company HR KB is insufficient |
| API | FastAPI | Backend and REST endpoints |
| Frontend | HTML/CSS/JavaScript | Employee-facing interface |
| Audit | SQLite | Decision-path logging |
| Packaging | Docker | Reproducible deployment |

## 7. Expected Business Value

- Reduce repetitive HR support questions.
- Help employees find and understand policies faster.
- Prioritize approved private HR knowledge.
- Reduce unsupported answers through evidence grading.
- Handle knowledge gaps with controlled web fallback.
- Provide source and workflow traces for transparency.
- Create a deployable, production-style HR AI product rather than only a notebook demo.

## 8. Project Structure

```
HR-Nexus/
├── app/
│   ├── api/routes.py
│   ├── core/config.py
│   ├── core/logging.py
│   ├── rag/state.py
│   ├── rag/vectorstore.py
│   ├── rag/workflow.py
│   ├── services/audit.py
│   ├── services/ingestion.py
│   ├── services./ingestion_pipeline.py
│   └── main.py
├── data/sample_kb/
│   ├── company_hr_handbook.md
│   └── hr_operations_runbook.md
├── static/
│   ├── css/style.css
│   └── js/app.js
├── templates/index.html
├── uploads/
├── Dockerfile
├── tests/
│   ├── test.py
├── requirements.txt
├── run.py
└── README.md
```

## 9. Setup

### Step 1 — Create and activate a virtual environment

```bash
python -m venv venv
```

Windows:

```bash
venv\Scripts\activate
```

macOS/Linux:

```bash
source venv/bin/activate
```

### Step 2 — Install dependencies

```bash
pip install -r requirements.txt
```

### Step 3 — Configure environment

Copy `.env.example` to `.env` and add your keys.

```env
OPENAI_API_KEY=your_openai_api_key_here
GEMINI_API_KEY=your_openai_api_key_here
GROQ_API_KEY=your_openai_api_key_here
TAVILY_API_KEY=your_tavily_api_key_here
PINECONE_API_KEY=your_pinecone_api_key_here

PINECONE_INDEX_NAME=fde-hr-policy-rag
PINECONE_NAMESPACE=company-hr-kb

OPENAI_MODEL=gpt-4o-mini
GROQ_MODEL=
GEMINI_MODEL=
EMBEDDING_MODEL=all-MiniLM-L6-v2

ADMIN_API_KEY=change-me-in-production
APP_ENV=development
```

### Step 4 — Load sample HR knowledge

```bash
python ingest_sample_kb.py
```

### Step 5 — Run the application

```bash
python run.py
```

Open `http://127.0.0.1:8080` and FastAPI docs at `http://127.0.0.1:8080/docs`.

## 10. Demo Scenarios

### Demo A — Private KB Success
Ask: **How many annual leave days do employees receive?**

Expected path:

```
Router → KB
Private KB Retrieval
KB Grade → GOOD
Generate from Private KB
```

### Demo B — Company Policy Question
Ask: **How many days per week can I work remotely?**

Expected result: answer from the internal HR handbook, without web search.

### Demo C — External / Current Information
Ask: **What are the latest public holiday rules in Bangladesh?**

Expected path when internal HR documents are insufficient:

```
Router → KB
Private KB Retrieval
KB Grade → WEAK
Tavily Search
Web Grade → GOOD
Web Answer
```

### Demo D — Weak Query Rewrite
Ask an ambiguous HR question such as: **What happens if mine is wrong?**

If neither private nor web evidence is sufficient, the workflow can rewrite the query, retry the KB, and eventually stop with insufficient evidence rather than hallucinating.

## 11. What Changed From the IT Support Reference

The application structure, graph topology, API shape, retrieval logic, ingestion layer, audit layer, Docker setup, and frontend behavior remain the same. Only domain-specific elements were changed: HR prompts, HR configuration names, UI wording, example questions, sample documents, and documentation.
