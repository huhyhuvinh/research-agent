from langchain.chat_models import init_chat_model

ALLOWED_MODELS = {
    "openai/gpt-oss-120b": "groq",
    "llama-3.3-70b-versatile": "groq",
    "qwen/qwen3-32b": "groq",
}

DEFAULT_MODEL = "openai/gpt-oss-120b"


def get_llm(model_name: str | None = None, temperature: float = 0):
    if not model_name or model_name not in ALLOWED_MODELS:
        model_name = DEFAULT_MODEL

    provider = ALLOWED_MODELS[model_name]
    return init_chat_model(
        model=model_name,
        model_provider=provider,
        temperature=temperature,
        max_retries=2,
        timeout=30,
    )
