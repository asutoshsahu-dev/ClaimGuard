"""Lightweight async HTTP load tester reporting throughput, error rate, and p50/p95/p99 latency."""

from __future__ import annotations

import asyncio
import sys
import time

import httpx


def _pct(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(round((pct / 100.0) * (len(sorted_vals) - 1)))))
    return round(sorted_vals[idx], 2)


async def run_load_test(url: str, total_requests: int = 100, concurrency: int = 10) -> int:
    sem = asyncio.Semaphore(concurrency)
    latencies: list[float] = []
    errors = 0

    async with httpx.AsyncClient(timeout=10.0) as client:
        async def _hit() -> None:
            nonlocal errors
            async with sem:
                t0 = time.perf_counter()
                try:
                    resp = await client.get(url)
                    if resp.status_code >= 400:
                        errors += 1
                except Exception:
                    errors += 1
                finally:
                    latencies.append((time.perf_counter() - t0) * 1000.0)

        started = time.perf_counter()
        await asyncio.gather(*[_hit() for _ in range(total_requests)])
        elapsed = max(0.001, time.perf_counter() - started)

    latencies.sort()
    print(f"URL: {url}")
    print(f"Requests: {total_requests} | Concurrency: {concurrency} | Elapsed: {elapsed:.2f}s")
    print(f"Throughput: {total_requests / elapsed:.1f} req/s | Errors: {errors}")
    print(
        f"Latency ms: p50={_pct(latencies, 50)} p95={_pct(latencies, 95)} p99={_pct(latencies, 99)}"
    )
    return 1 if errors > 0 else 0


def main() -> int:
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000/health"
    total = int(sys.argv[2]) if len(sys.argv) > 2 else 100
    conc = int(sys.argv[3]) if len(sys.argv) > 3 else 10
    return asyncio.run(run_load_test(url, total, conc))


if __name__ == "__main__":
    raise SystemExit(main())
