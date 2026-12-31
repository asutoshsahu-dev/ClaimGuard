import json
import logging
import threading
from collections import defaultdict, deque
from datetime import UTC, datetime

from app.config import Settings


class JsonLogFormatter(logging.Formatter):
    """Structured JSON log formatter for production observability pipelines."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for key in ("request_id", "method", "path", "status_code", "duration_ms"):
            val = getattr(record, key, None)
            if val is not None:
                payload[key] = val
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(settings: Settings) -> None:
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    if not root.handlers:
        handler = logging.StreamHandler()
        root.addHandler(handler)
    formatter: logging.Formatter = (
        JsonLogFormatter()
        if settings.is_production
        else logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s")
    )
    for handler in root.handlers:
        handler.setFormatter(formatter)


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(round((pct / 100.0) * (len(sorted_vals) - 1)))))
    return round(sorted_vals[idx], 2)


class LatencyMetrics:
    """Rolling in-memory request latency recorder exposing p50, p95, and p99."""

    def __init__(self, max_samples_per_route: int = 200) -> None:
        self._lock = threading.Lock()
        self._max = max_samples_per_route
        self._samples: dict[str, deque[float]] = defaultdict(lambda: deque(maxlen=self._max))
        self._counts: dict[str, int] = defaultdict(int)
        self._errors: dict[str, int] = defaultdict(int)

    def record(self, route_key: str, duration_ms: float, status_code: int) -> None:
        with self._lock:
            self._samples[route_key].append(duration_ms)
            self._counts[route_key] += 1
            if status_code >= 500:
                self._errors[route_key] += 1

    def snapshot(self) -> dict[str, object]:
        with self._lock:
            routes: dict[str, dict[str, object]] = {}
            all_vals: list[float] = []
            total_requests = 0
            total_errors = 0
            for key, dq in self._samples.items():
                vals = sorted(dq)
                all_vals.extend(vals)
                cnt = self._counts[key]
                err = self._errors[key]
                total_requests += cnt
                total_errors += err
                routes[key] = {
                    "count": cnt,
                    "errors_5xx": err,
                    "p50_ms": _percentile(vals, 50),
                    "p95_ms": _percentile(vals, 95),
                    "p99_ms": _percentile(vals, 99),
                }
            all_vals.sort()
            return {
                "total_requests": total_requests,
                "total_errors_5xx": total_errors,
                "overall_p50_ms": _percentile(all_vals, 50),
                "overall_p95_ms": _percentile(all_vals, 95),
                "overall_p99_ms": _percentile(all_vals, 99),
                "routes": routes,
            }

    def reset(self) -> None:
        with self._lock:
            self._samples.clear()
            self._counts.clear()
            self._errors.clear()


metrics = LatencyMetrics()


def init_optional_telemetry(settings: Settings) -> None:
    """Initializes Sentry and OpenTelemetry if DSN/endpoint and packages are configured."""
    logger = logging.getLogger("claimguard.observability")
    if settings.sentry_dsn:
        try:
            import sentry_sdk  # type: ignore[import-not-found]

            sentry_sdk.init(dsn=settings.sentry_dsn, environment=settings.app_env, traces_sample_rate=0.1)
            logger.info("Sentry error tracking initialized.")
        except ImportError:
            logger.warning("SENTRY_DSN is set but sentry-sdk is not installed.")
    if settings.otel_exporter_otlp_endpoint:
        try:
            from opentelemetry import trace  # type: ignore[import-not-found]
            from opentelemetry.sdk.resources import Resource  # type: ignore[import-not-found]
            from opentelemetry.sdk.trace import TracerProvider  # type: ignore[import-not-found]

            provider = TracerProvider(resource=Resource.create({"service.name": settings.app_name}))
            trace.set_tracer_provider(provider)
            logger.info("OpenTelemetry tracer provider initialized.")
        except ImportError:
            logger.warning("OTEL_EXPORTER_OTLP_ENDPOINT is set but opentelemetry packages are not installed.")
