from typing import Protocol

import httpx

from app.config import Settings


class EmbeddingProvider(Protocol):
    enabled: bool

    def embed_texts(self, texts: list[str]) -> list[list[float]]: ...


class DisabledEmbeddingProvider:
    enabled = False

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return []


class OpenAIEmbeddingProvider:
    enabled = True

    def __init__(self, settings: Settings) -> None:
        self.base_url = settings.embedding_base_url.rstrip("/")
        self.api_key = settings.embedding_api_key
        self.model = settings.embedding_model
        self.dimensions = settings.embedding_dimensions

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        payload: dict[str, object] = {"model": self.model, "input": texts}
        if self.dimensions:
            payload["dimensions"] = self.dimensions
        with httpx.Client(timeout=30.0) as client:
            resp = client.post(
                f"{self.base_url}/embeddings",
                headers={"Authorization": f"Bearer {self.api_key}"},
                json=payload,
            )
            resp.raise_for_status()
            data = resp.json()["data"]
            data.sort(key=lambda item: item["index"])
            return [list(map(float, item["embedding"])) for item in data]


def get_embedding_provider(settings: Settings) -> EmbeddingProvider:
    if settings.embeddings_enabled:
        return OpenAIEmbeddingProvider(settings)
    return DisabledEmbeddingProvider()
