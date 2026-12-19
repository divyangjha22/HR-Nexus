from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]

class Settings(BaseSettings):
    app_name: str = "HR-Nexus - Enterprise HR Policy & Employee Support Agentic RAG Copilot"
    app_env: str = "development"

    # Active LLM switcher (just change these two values to switch providers/models)
    active_llm_provider: str = "google"  # google | openai | anthropic | groq | nvidia
    active_llm_model: str = "gemini-2.5-flash"

    # Optional per-role model overrides (leave empty to fall back to active_llm_*)
    router_llm_model: str = ""
    grader_llm_model: str = ""
    synthesizer_llm_model: str = ""

    # Guardrails & PII
    enable_input_guardrails: bool = True
    redact_pii_in_queries: bool = True
    ingest_pii_action: str = "redact"  # redact | flag | block

    # Provider API keys
    groq_api_key: str = ""
    nvidia_api_key: str = ""
    google_api_key: str = ""
    anthropic_api_key: str = ""
    openai_api_key: str = ""
    tavily_api_key: str = ""
    pinecone_api_key: str = ""

    # Pinecone
    pinecone_index_name: str = "nexus-hr-policies-hub"
    pinecone_namespace: str = "nexus-hr-hub"

    # Default model names per provider
    embedding_model: str = "all-MiniLM-L6-v2"
    groq_model: str = "openai/gpt-oss-120b"
    nvidia_model: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    gemini_model: str = "gemini-2.5-flash"
    anthropic_model: str = "claude-3-5-sonnet-20241022"
    openai_model: str = "gpt-4o-mini"

    # Logging & Observability
    log_format: str = "json"  # json | text
    log_level: str = "INFO"
    log_llm_io: bool = True
    log_io_max_chars: int = 800

    # Agent settings
    top_k: int = 4
    max_retries: int = 1

    # Security & Storage
    admin_api_key: str = ""
    audit_db_path: str = str(BASE_DIR / "data" / "audit.db")
    upload_dir: str = str(BASE_DIR / "uploads")
    sample_kb_dir: str = str(BASE_DIR / "data" / "sample_kb")

    model_config = SettingsConfigDict(env_file=str(BASE_DIR / ".env"), extra="ignore")

@lru_cache
def get_settings() -> Settings:
    return Settings()