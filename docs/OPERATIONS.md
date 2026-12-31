# ClaimGuard Operations & Pre-Launch Runbook

This guide documents infrastructure, reliability, security, and pre-launch items that run outside application source code (hosting, DNS, managed databases, monitoring, and backup verification).

## 1. Custom Domain, HTTPS, CDN & Compression
- Hosting: Vercel serves the frontend behind a global edge CDN with automatic Brotli/Gzip compression and forced HTTPS.
- Custom domain: Connect your apex/subdomain in Vercel Project Settings > Domains, then set `FRONTEND_ORIGIN` and `PUBLIC_APP_URL` to the production `https://` origin and `VITE_PUBLIC_SITE_URL` if using a custom domain.
- Security headers & caching: Defined in `vercel.json` (immutable cache on `/assets/*`, CSP, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`) and mirrored on FastAPI responses in `backend/app/main.py`.

## 2. Database Pooling, RLS, Read Replicas & Partitioning
- Pooling: Managed via SQLAlchemy (`DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `DB_POOL_TIMEOUT_SECONDS`, `DB_POOL_RECYCLE_SECONDS`, `pool_pre_ping=True`). For Neon serverless Postgres, use the pooled connection URL for application traffic and the unpooled URL for Alembic migrations.
- Row-Level Security (RLS): Migration `0005_auth_security_and_indexes` enables RLS policies on tenant-owned tables in PostgreSQL. Request dependencies invoke `set_rls_user_context(db, user.id)` per transaction.
- Read replicas: Introduce a read replica URL when read queries consistently exceed 70% of primary database CPU or p95 read latency climbs above 100 ms.
- Partitioning: Partition `audit_logs` or `notifications` by month (`created_at`) once individual tables exceed ~20M rows.

## 3. Caching, Rate Limiting & Scaling
- Servers are stateless: refresh tokens live in PostgreSQL (`refresh_tokens`) and uploaded files live in private Vercel Blob (`STORAGE_BACKEND=vercel_blob`).
- Configure `REDIS_URL` (e.g., Upstash Redis) in production so dashboard caching and sliding-window rate limits are shared across serverless instances/workers.
- Horizontal scaling, load balancing, and autoscaling are handled automatically by Vercel Functions or by running multiple stateless Uvicorn workers behind a managed load balancer in container deployments.
- Circuit breakers (`app/services/circuit_breaker.py`) pause outbound LLM and email calls after repeated upstream failures and probe recovery automatically.

## 4. Background Jobs & Dead-Letter Queue
- Scheduled reminders run via `.github/workflows/daily-reminders.yml` calling `POST /api/v1/jobs/run-reminders` with `X-CRON-SECRET`.
- Outbox rows failing 3 attempts transition automatically to `dead_letter` status (`notification_outbox.status = 'dead_letter'`).
- Admin accounts (`users.role = 'admin'`) inspect and requeue failed events via `GET /api/v1/admin/outbox/dead-letters` and `POST /api/v1/admin/outbox/{id}/retry`.

## 5. Observability, Tracing & Uptime
- Production logs are emitted as structured JSON (`JsonLogFormatter`) with `request_id`, `method`, `path`, `status_code`, and `duration_ms`.
- Per-route p50/p95/p99 latency is recorded in `app/observability.py` and exposed at `GET /metrics` (guarded by `X-CRON-SECRET`).
- Optional Sentry error tracking activates when `SENTRY_DSN` is set and `sentry-sdk` is installed.
- Optional OpenTelemetry tracing activates when `OTEL_EXPORTER_OTLP_ENDPOINT` is set and OpenTelemetry SDK packages are installed.
- Configure external uptime probes against `GET /health` (liveness) and `GET /ready` (database + Redis connectivity).

## 6. Backups, Restore Drills, Staging & Rollbacks
- Enable automated daily point-in-time backups / snapshots in Neon (or managed Postgres).
- Manual local/CI backups with SHA-256 checksums:
  ```bash
  python backend/scripts/backup_db.py
  python backend/scripts/verify_restore.py backend/backups/<file>.sqlite3
  ```
- For PostgreSQL backups, verify with `pg_restore --list <file>.dump` and test restoring into an isolated staging branch before production changes.
- Staging: Use Vercel Preview Deployments linked to a separate Neon staging branch and distinct `JWT_SECRET_KEY`/`CRON_SECRET`.
- Rollback: Promote the previous healthy deployment in Vercel Deployments (instant rollback) and pair database changes with backward-compatible Alembic migrations.

## 7. Load Testing
Run the built-in load tester against a staging/local endpoint:
```bash
python backend/scripts/load_test.py http://127.0.0.1:8000/health 200 20
```

## 8. Feature Flags
Override runtime toggles with `FEATURE_FLAGS_JSON` (read via `GET /api/v1/features`), e.g.:
```json
{"two_factor_auth": true, "email_verification_banner": true, "ai_assistant": true, "document_rescan": true}
```

## 9. External Pre-Launch Items Requiring Account Access
These items cannot be completed solely from source code and must be verified in your hosting/provider dashboards:
1. Verify custom domain DNS and SSL certificate issuance (item 216).
2. Provision production `REDIS_URL`, `EMAIL_PROVIDER`/`EMAIL_API_KEY`, `SENTRY_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT`, and `WEBHOOK_SECRET` secrets.
3. Confirm automated daily backup retention and run one quarterly restore drill against a staging database (items 171, 178, 231).
4. Configure external uptime alerting (e.g., Better Stack / Checkly) on `/health` and `/ready` (item 165).
5. Run a post-deploy smoke test confirming `/health`, `/ready`, login, upload, and delete flows (items 179, 224-225, 230).
