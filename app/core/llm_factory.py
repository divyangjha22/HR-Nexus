from langchain_core.language_models.chat_models import BaseChatModel
from app.core.config import get_settings
from app.core.observability import LLMObservabilityCallback

settings = get_settings()

_PROVIDER_DEFAULT_MODELS = {
    "google": lambda s: s.gemini_model,
    "openai": lambda s: s.openai_model,
    "anthropic": lambda s: s.anthropic_model,
    "groq": lambda s: s.groq_model,
    "nvidia": lambda s: s.nvidia_model,
}

def _build_chat_model(provider: str, model: str, temperature: float, callbacks: list) -> BaseChatModel:
    if provider == "google":
        from langchain_google_genai import ChatGoogleGenerativeAI
        if not settings.google_api_key: raise RuntimeError("GOOGLE_API_KEY is missing")
        
        return ChatGoogleGenerativeAI(
            model=model,
            temperature=temperature,
            api_key=settings.google_api_key,
            callbacks=callbacks,
        )

    if provider == "openai":
        from langchain_openai import ChatOpenAI
        if not settings.openai_api_key: raise RuntimeError("OPENAI_API_KEY is missing")
        
        return ChatOpenAI(
            model=model,
            temperature=temperature,
            api_key=settings.openai_api_key,
            callbacks=callbacks,
        )

    if provider == "anthropic":
        from langchain_anthropic import ChatAnthropic
        if not settings.anthropic_api_key: raise RuntimeError("ANTHROPIC_API_KEY is missing")
        
        return ChatAnthropic(
            model=model,
            temperature=temperature,
            api_key=settings.anthropic_api_key,
            callbacks=callbacks,
        )

    if provider == "groq":
        from langchain_groq import ChatGroq
        if not settings.groq_api_key: raise RuntimeError("GROQ_API_KEY is missing")

        return ChatGroq(
            model=model,
            temperature=temperature,
            api_key=settings.groq_api_key,
            callbacks=callbacks,
        )

    if provider == "nvidia":
        from langchain_nvidia_ai_endpoints import ChatNVIDIA
        if not settings.nvidia_api_key: raise RuntimeError("NVIDIA_API_KEY is missing")

        return ChatNVIDIA(
            model=model,
            temperature=temperature,
            api_key=settings.nvidia_api_key,
            callbacks=callbacks,
        )

    supported = ", ".join(sorted(_PROVIDER_DEFAULT_MODELS.keys()))
    raise ValueError(f"Unsupported LLM provider '{provider}'. Supported: {supported}")

def get_llm(provider: str | None = None, model: str | None = None, temperature: float = 0.0, role: str = "default") -> BaseChatModel:
    resolved_provider = (provider or settings.active_llm_provider or "google").strip().lower()

    if model: resolved_model = model
    elif role == "router" and settings.router_llm_model: resolved_model = settings.router_llm_model
    elif role == "grader" and settings.grader_llm_model: resolved_model = settings.grader_llm_model
    elif role == "synthesizer" and settings.synthesizer_llm_model: resolved_model = settings.synthesizer_llm_model
    elif provider is None and settings.active_llm_model: resolved_model = settings.active_llm_model
    else: resolved_model = _PROVIDER_DEFAULT_MODELS[resolved_provider](settings)

    callback = LLMObservabilityCallback(provider=resolved_provider, model=resolved_model, role=role)

    return _build_chat_model(resolved_provider, resolved_model, temperature, callbacks=[callback])

def get_structured_llm(schema, role: str = "default", provider: str | None = None, model: str | None = None):
    """Returns a structured-output LLM compatible across Google, Groq, OpenAI, Anthropic, and NVIDIA."""
    resolved_provider = (provider or settings.active_llm_provider or "google").strip().lower()
    chat_model = get_llm(provider=provider, model=model, temperature=0.0, role=role)

    if resolved_provider == "groq":
        return chat_model.with_structured_output(schema, method="json_mode")

    return chat_model.with_structured_output(schema)
