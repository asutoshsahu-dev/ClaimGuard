import threading
import time


class CircuitOpenError(RuntimeError):
    """Raised when an external dependency circuit breaker is currently open."""


class CircuitBreaker:
    """Thread-safe closed/open/half-open circuit breaker for unreliable external APIs."""

    def __init__(
        self,
        name: str,
        *,
        failure_threshold: int = 5,
        recovery_seconds: float = 30.0,
    ) -> None:
        self.name = name
        self.failure_threshold = max(1, failure_threshold)
        self.recovery_seconds = max(1.0, recovery_seconds)
        self._lock = threading.Lock()
        self._failure_count = 0
        self._opened_at: float | None = None

    @property
    def state(self) -> str:
        with self._lock:
            if self._opened_at is None:
                return "closed"
            if time.monotonic() - self._opened_at >= self.recovery_seconds:
                return "half_open"
            return "open"

    def before_call(self) -> None:
        with self._lock:
            if self._opened_at is None:
                return
            if time.monotonic() - self._opened_at >= self.recovery_seconds:
                # Allow one probe request in half-open state.
                return
            raise CircuitOpenError(f"Service '{self.name}' is temporarily paused after repeated failures.")

    def record_success(self) -> None:
        with self._lock:
            self._failure_count = 0
            self._opened_at = None

    def record_failure(self) -> None:
        with self._lock:
            self._failure_count += 1
            if self._failure_count >= self.failure_threshold:
                self._opened_at = time.monotonic()

    def reset(self) -> None:
        with self._lock:
            self._failure_count = 0
            self._opened_at = None


llm_circuit = CircuitBreaker("llm", failure_threshold=5, recovery_seconds=30.0)
email_circuit = CircuitBreaker("email", failure_threshold=5, recovery_seconds=60.0)
