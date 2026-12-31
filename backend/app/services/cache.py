import json
import logging
import threading
import time
from typing import Any

from app.config import Settings

logger = logging.getLogger("claimguard.cache")


class CacheBackend:
    """Optional Redis-backed cache with safe in-process TTL fallback."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._memory: dict[str, tuple[float, str]] = {}
        self._redis: Any = None
        self._redis_url = ""

    def configure(self, settings: Settings) -> None:
        url = (settings.redis_url or "").strip()
        if url == self._redis_url:
            return
        self._redis_url = url
        self._redis = None
        if not url:
            return
        try:
            import redis  # type: ignore[import-not-found]

            client = redis.from_url(url, decode_responses=True, socket_timeout=2.0)
            client.ping()
            self._redis = client
            logger.info("Connected Redis cache backend.")
        except Exception as exc:
            logger.warning("Redis unavailable; using in-process cache fallback: %s", type(exc).__name__)
            self._redis = None

    @property
    def is_redis_connected(self) -> bool:
        return self._redis is not None

    def get_json(self, key: str) -> Any | None:
        if self._redis is not None:
            try:
                raw = self._redis.get(key)
                return json.loads(raw) if raw is not None else None
            except Exception as exc:
                logger.warning("Redis GET failed: %s", type(exc).__name__)
        now = time.monotonic()
        with self._lock:
            entry = self._memory.get(key)
            if entry is None:
                return None
            expires_at, raw = entry
            if expires_at <= now:
                self._memory.pop(key, None)
                return None
            return json.loads(raw)

    def set_json(self, key: str, value: Any, ttl_seconds: int = 30) -> None:
        serialized = json.dumps(value, default=str)
        if self._redis is not None:
            try:
                self._redis.setex(key, ttl_seconds, serialized)
                return
            except Exception as exc:
                logger.warning("Redis SET failed: %s", type(exc).__name__)
        now = time.monotonic()
        with self._lock:
            if len(self._memory) > 512:
                stale = [k for k, (exp, _) in self._memory.items() if exp <= now]
                for k in stale:
                    self._memory.pop(k, None)
            self._memory[key] = (now + ttl_seconds, serialized)

    def delete_prefix(self, prefix: str) -> None:
        if self._redis is not None:
            try:
                keys = list(self._redis.scan_iter(match=f"{prefix}*", count=100))
                if keys:
                    self._redis.delete(*keys)
            except Exception as exc:
                logger.warning("Redis DELETE prefix failed: %s", type(exc).__name__)
        with self._lock:
            matching = [k for k in self._memory if k.startswith(prefix)]
            for k in matching:
                self._memory.pop(k, None)

    def ping(self) -> bool:
        if self._redis is None:
            return False
        try:
            return bool(self._redis.ping())
        except Exception:
            return False

    def increment_window(self, bucket: str, window_seconds: int) -> int | None:
        """Atomic Redis fixed-window counter; returns None when Redis is not configured."""
        if self._redis is None:
            return None
        key = f"rl:{bucket}:{int(time.time() // max(1, window_seconds))}"
        try:
            pipe = self._redis.pipeline()
            pipe.incr(key)
            pipe.expire(key, window_seconds + 2)
            count, _ = pipe.execute()
            return int(count)
        except Exception as exc:
            logger.warning("Redis rate-limit check failed: %s", type(exc).__name__)
            return None

    def close(self) -> None:
        if self._redis is not None:
            try:
                self._redis.close()
            except Exception:
                pass
            self._redis = None
        with self._lock:
            self._memory.clear()


cache = CacheBackend()
