from pydantic_settings import BaseSettings, SettingsConfigDict
from functools import lru_cache
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]

class Settings(BaseSettings):
    app_name: str = "HR-Nexus - Enterprise HR Policy & Employee Support Agentic RAG Copilot"
    app_env: str = "development"

    groq_api_key: str = ""
    nvidia_api_key: str = ""
    google_api_key: str = ""
    anthropic_api_key: str = ""
    openai_api_key: str = ""
    tavily_api_key: str = ""
    pinecone_api_key: str = ""

    pinecone_index_name: str = "nexus-hr-policies-hub"
    pinecone_namespace: str = "nexus-hr-hub"

    embedding_model: str = "all-MiniLM-L6-v2"
    groq_model: str = "openai/gpt-oss-120b"
    nvidia_model: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    gemini_model: str = "gemini-2.5-flash"
    anthropic_model: str = "claude-3-5-sonnet-20241022"
    openai_model: str = "gpt-4o-mini"

    top_k: int = 4 # Number of top documents to retrieve for context
    max_retries: int = 1 # Agent Loop

    admin_api_key: str = "" # Admin API Key for secure access to admin endpoints
    audit_db_path: str = str(BASE_DIR / "data" / "audit.db") # Path to the SQLite database for audit logging

    upload_dir: str = str(BASE_DIR / "uploads") # Directory for storing uploaded files
    sample_kb_dir: str = str(BASE_DIR / "data" / "sample_kb") # Directory for storing sample knowledge base files

    model_config = SettingsConfigDict(env_file=str(BASE_DIR / ".env"), extra="ignore") # Load environment variables from .env file and ignore extra fields

@lru_cache
def get_settings() -> Settings:
    return Settings()