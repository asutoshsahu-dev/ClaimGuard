import logging
import time
from dataclasses import dataclass, field

import httpx

from app.config import Settings
from app.services.circuit_breaker import llm_circuit

logger = logging.getLogger("claimguard.ai")

_RETRY_STATUSES = {429, 502, 503, 504}


@dataclass
class TokenUsageStats:
    calls: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    failures: int = 0
    last_model: str = ""
    extra: dict[str, int] = field(default_factory=dict)


class GroqClient:
    """Reusable backend-only LLM client with timeouts, retries, fallback model, and safe logging."""

    def __init__(self, settings: Settings) -> None:
        self.provider = settings.active_llm_provider
        self.base_url = settings.active_llm_base_url.rstrip("/")
        self.api_key = settings.active_llm_api_key
        self.primary_model = settings.active_llm_model
        self.fallback_model = settings.groq_fallback_model.strip()
        self.timeout = settings.llm_timeout_seconds
        self.usage = TokenUsageStats(last_model=self.primary_model)

    @property
    def enabled(self) -> bool:
        return bool(self.provider and self.api_key and self.primary_model)

    def _models_to_try(self) -> list[str]:
        models = [self.primary_model]
        if self.fallback_model and self.fallback_model != self.primary_model:
            models.append(self.fallback_model)
        return models

    def complete_json(self, system: str, user: str, *, max_retries: int = 2) -> tuple[str, str]:
        """Calls chat completions expecting JSON output. Returns (content, model_used)."""
        if not self.enabled:
            raise RuntimeError("LLM provider is not configured.")
        llm_circuit.before_call()

        last_err: Exception | None = None
        for model in self._models_to_try():
            for attempt in range(max_retries + 1):
                try:
                    with httpx.Client(timeout=self.timeout) as client:
                        resp = client.post(
                            f"{self.base_url}/chat/completions",
                            headers={"Authorization": f"Bearer {self.api_key}"},
                            json={
                                "model": model,
                                "temperature": 0,
                                "response_format": {"type": "json_object"},
                                "messages": [
                                    {"role": "system", "content": system},
                                    {"role": "user", "content": user},
                                ],
                            },
                        )
                    if resp.status_code in _RETRY_STATUSES and attempt < max_retries:
                        wait = min(4.0, 0.6 * (2**attempt))
                        logger.warning(
                            "AI transient status=%s model=%s attempt=%s; retrying in %.1fs",
                            resp.status_code,
                            model,
                            attempt + 1,
                            wait,
                        )
                        time.sleep(wait)
                        continue
                    resp.raise_for_status()
                    data = resp.json()
                    content = str(data["choices"][0]["message"]["content"])
                    usage = data.get("usage") or {}
                    self.usage.calls += 1
                    self.usage.prompt_tokens += int(usage.get("prompt_tokens") or 0)
                    self.usage.completion_tokens += int(usage.get("completion_tokens") or 0)
                    self.usage.last_model = model
                    llm_circuit.record_success()
                    return content, model
                except httpx.HTTPStatusError as exc:
                    last_err = exc
                    self.usage.failures += 1
                    logger.warning(
                        "AI HTTP failure status=%s provider=%s model=%s",
                        exc.response.status_code,
                        self.provider,
                        model,
                    )
                    break  # try fallback model if configured
                except (httpx.TimeoutException, httpx.TransportError) as exc:
                    last_err = exc
                    self.usage.failures += 1
                    if attempt < max_retries:
                        time.sleep(0.5 * (2**attempt))
                        continue
                    logger.warning(
                        "AI transport/timeout failure provider=%s model=%s",
                        self.provider,
                        model,
                    )
                    break
        if last_err is not None:
            llm_circuit.record_failure()
            raise last_err
        llm_circuit.record_failure()
        raise RuntimeError("LLM request failed.")
