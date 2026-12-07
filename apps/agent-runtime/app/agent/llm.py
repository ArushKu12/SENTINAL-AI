from langchain_ollama import ChatOllama

from app.config import Settings


def build_llm(s: Settings) -> ChatOllama:
    return ChatOllama(
        model=s.ollama_model,
        base_url=s.ollama_base_url,
        temperature=0,
        reasoning=s.ollama_reasoning,
    )
