# Approximate USD pricing per 1,000,000 tokens: (input_per_1m, output_per_1m)
# Update these rates as provider pricing changes.
MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    # Google Gemini
    "gemini-2.5-flash": (0.15, 0.60),
    "gemini-2.5-pro": (1.25, 10.00),
    "gemini-2.0-flash": (0.10, 0.40),
    # OpenAI
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4.1-mini": (0.40, 1.60),
    # Anthropic
    "claude-3-5-sonnet-20241022": (3.00, 15.00),
    "claude-3-5-haiku-20241022": (0.80, 4.00),
    # Groq / Open weights (low-cost or free-tier)
    "openai/gpt-oss-120b": (0.00, 0.00),
    "llama-3.3-70b-versatile": (0.59, 0.79),
    # NVIDIA NIM
    "nvidia/nemotron-3.5-lightning-30b-a3b": (0.00, 0.00),
}

def calculate_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    normalized = (model or "").strip().lower()
    in_rate, out_rate = MODEL_PRICING_PER_1M.get(normalized, (0.0, 0.0))
    cost = (input_tokens / 1_000_000) * in_rate + (output_tokens / 1_000_000) * out_rate
    return round(cost, 8)
