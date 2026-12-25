# ClaimGuard

ClaimGuard is a personal purchase, warranty, document, and subscription protection platform built with FastAPI, SQLAlchemy 2.x, Alembic, PostgreSQL/pgvector, and React + TypeScript + Tailwind CSS.

Every date, deadline, currency amount (stored as integer paise), and reminder dispatch is handled by deterministic backend logic. Optional OCR, LLM extraction, embeddings, and email providers sit behind replaceable interfaces so the core vault works cleanly offline without external API keys.

## What it does

- **Purchase vault & return tracking** — store receipts, merchant/invoice/serial metadata, INR amounts in integer paise, and return/replacement/exchange windows with explicit source basis.
- **Multi-part component warranties** — attach independent warranty coverages (e.g., laptop chassis 24m, battery 12m, charger 6m) using calendar-month arithmetic (clamping Jan 31 + 1 month → Feb 28/29).
- **Subscription & trial guard** — track free trials and recurring charges, surface trials renewing within 72 hours, link out to cancellation pages, and suppress reminders after manual cancellation.
- **Invoice parsing & evidence review** — validate uploads via magic bytes (`PDF`/`JPG`/`PNG`/`WEBP`), deduplicate per user by SHA-256, extract PDF text (plus optional Tesseract OCR), run schema-validated LLM or regex fallback extraction with source page snippets, and require human confirmation before saving.
- **Grounded document search & Q&A** — page-aware chunking with strict SQL `user_id` ownership filtering before ranking; supports PostgreSQL `pgvector` hybrid retrieval or transparent keyword fallback with citations and `insufficient_evidence` protection.
- **Idempotent reminders** — scheduled job protected by `X-CRON-SECRET`, unique-constraint idempotency claims, transactional outbox, and exponential retry backoff.
- **Claim Ready Pack** — generates a copy-ready support email draft from confirmed database records with explicit placeholders for missing information (never claims legal eligibility).

## Architecture

```mermaid
flowchart LR
  UI["React + Vite + TypeScript UI"] --> API["FastAPI REST API (/api/v1)"]
  Cron["GitHub Actions Daily Cron"] -->|"X-CRON-SECRET"| API
  API --> Services["Deterministic Services<br/>(dates, warranties, timeline, claim pack)"]
  API --> Pipeline["Document Pipeline<br/>(pypdf + optional OCR + extraction)"]
  API --> RAG["Scoped RAG & Search<br/>(user_id filter before rank)"]
  API --> DB[("PostgreSQL 16 + pgvector<br/>(SQLite fallback for dev/tests)")]
  Pipeline --> Store[("Private File Storage<br/>(local dev / S3 prod)")]
  Services --> Outbox["Notification Outbox"]
  Outbox --> Email["Optional Email Adapter<br/>(Resend / SMTP)"]
```

## Project structure

```text
ClaimGuard/
├── CLAIMGUARD_AI_BUILD_BLUEPRINT.md   # Product & engineering specification
├── LICENSE                            # MIT License
├── README.md
├── .env.example                       # Documented environment placeholders
├── .gitignore
├── docker-compose.yml                 # Local PostgreSQL 16 + pgvector + backend
├── .github/
│   └── workflows/
│       ├── ci.yml                     # Ruff, Alembic, pytest, tsc, Vitest, Vite build
│       └── daily-reminders.yml        # Scheduled reminder trigger (09:00 IST)
├── backend/
│   ├── Dockerfile
│   ├── pyproject.toml                 # Dependencies, pytest, and ruff config
│   ├── alembic.ini
│   ├── alembic/
│   │   ├── env.py
│   │   ├── script.py.mako
│   │   └── versions/
│   │       └── 0001_initial_schema.py # Full relational + pgvector + FTS migration
│   ├── app/
│   │   ├── main.py                    # FastAPI app, CORS, request ID, security headers
│   │   ├── config.py                  # Settings & production startup guards
│   │   ├── database.py                # SQLAlchemy 2.x engine & session factory
│   │   ├── dependencies.py            # Bearer JWT & X-CRON-SECRET dependencies
│   │   ├── errors.py                  # Unified JSON error contract
│   │   ├── models.py                  # All 11 ORM models & constraints
│   │   ├── schemas.py                 # Pydantic v2 request/response contracts
│   │   ├── integrations/
│   │   │   ├── storage.py             # Private local storage backend (S3 hook point)
│   │   │   ├── llm.py                 # OpenAI-compatible extractor/RAG + regex fallback
│   │   │   ├── embeddings.py          # Embedding provider + disabled fallback
│   │   │   └── email.py               # Resend / SMTP / disabled adapters
│   │   ├── services/
│   │   │   ├── auth_service.py        # Argon2id, JWT, demo user, rate limiter
│   │   │   ├── date_service.py        # Calendar-month math, urgency, INR formatting
│   │   │   ├── purchase_service.py    # Transactional items/coverages + idempotency
│   │   │   ├── invoice_pipeline.py    # Signature checks, SHA-256, pypdf, OCR, chunking
│   │   │   ├── timeline_service.py    # Unified deadline timeline & dashboard KPIs
│   │   │   ├── reminder_service.py    # Idempotent scanner & transactional outbox
│   │   │   ├── claim_pack_service.py  # Grounded email draft with placeholders
│   │   │   ├── rag_service.py         # User-scoped hybrid/keyword search & Q&A
│   │   │   └── ai/
│   │   │       ├── groq_client.py            # Centralized Groq client (retries, fallback, usage)
│   │   │       ├── document_classifier.py    # 8-type auto classification + heuristic fallback
│   │   │       ├── document_assistant.py     # Hardened AI Copilot + persisted conversations
│   │   │       ├── warranty_claim_generator.py # Grounded claim draft builder + DB history
│   │   │       ├── subscription_analyzer.py  # Cost math, 7d trials, duplicate detection
│   │   │       └── deadline_intelligence.py  # Deterministic 0-100 priority scoring
│   │   └── routers/
│   │       ├── health.py              # /health, /ready
│   │       ├── auth.py                # /api/v1/auth/*
│   │       ├── items.py               # /api/v1/items/*, coverages, claim-pack
│   │       ├── coverages.py           # /api/v1/coverages/*
│   │       ├── documents.py           # /api/v1/documents/*, /parse-invoice*
│   │       ├── subscriptions.py       # /api/v1/subscriptions/*
│   │       ├── timeline.py            # /api/v1/timeline, /dashboard/summary
│   │       ├── notifications.py       # /api/v1/notifications/*, preferences
│   │       ├── assistant.py           # /api/v1/search, /assistant/ask
│   │       ├── ai.py                  # /api/v1/ai/* (copilot, classify, claim, analyze, deadlines)
│   │       ├── coverage.py            # /api/v1/warranties, /returns, /system/status
│   │       ├── insights.py            # /api/v1/insights/* (overview, spending, warranties)
│   │       └── jobs.py                # /api/v1/jobs/run-reminders
│   ├── scripts/
│   │   ├── seed_demo.py               # Idempotent synthetic demo seeder (--reset)
│   │   └── run_reminders.py           # Local CLI wrapper for reminder job
│   └── tests/                         # 26 pytest checks across 13 modules
└── frontend/
    ├── package.json
    ├── index.html
    ├── vite.config.ts
    ├── vitest.config.ts
    ├── tsconfig.json
    └── src/
        ├── main.tsx
        ├── index.css                  # Design tokens & self-hosted IBM Plex fonts
        ├── app/
        │   ├── App.tsx                # Protected routes & router config
        │   └── AuthContext.tsx
        ├── api/
        │   ├── client.ts              # Typed REST client with ApiError
        │   └── types.ts
        ├── lib/
        │   └── format.ts              # INR/paise, dates, remaining-time helpers
        ├── components/
        │   ├── ui.tsx                 # Reusable accessible UI primitives
        │   └── Layout.tsx             # Sidebar app shell & mobile drawer
        ├── pages/
        │   ├── AuthPage.tsx           # Sign in, register, Try demo account
        │   ├── DashboardPage.tsx      # KPI strip, timeline, 72h trials, AI prompts
        │   ├── PurchasesPage.tsx      # Filterable ledger + document-text hits
        │   ├── AddPurchasePage.tsx    # Upload / paste / manual + evidence review
        │   ├── PurchaseDetailPage.tsx # Item ledger, component warranties, files
        │   ├── ClaimPackPage.tsx      # AI claim draft generator, copy & download .txt
        │   ├── ReturnsWarrantiesPage.tsx # Unified warranties & return-status tracker
        │   ├── SubscriptionsPage.tsx  # Trial & plan guard + subscription analysis
        │   ├── DocumentsPage.tsx      # Private vault, classification & RAG Q&A
        │   ├── NotificationsPage.tsx  # Inbox & email reminder preferences
        │   ├── AssistantPage.tsx      # Persisted AI Copilot chat
        │   ├── InsightsPage.tsx       # Recharts spending & warranty analytics
        │   └── SettingsPage.tsx       # Timezone, reminder schedule, system status, privacy
        └── test/
            ├── setup.ts
            └── app.test.tsx           # Vitest + React Testing Library checks
```

## API overview

All application routes are prefixed with `/api/v1`. Operational probes sit at `/health` and `/ready`. Interactive OpenAPI docs are served at `/docs`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/demo`, `POST /auth/refresh`, `POST /auth/logout`, `GET / PATCH / DELETE /auth/me` |
| Purchases & warranties | `GET / POST /items`, `GET / PATCH / DELETE /items/{id}`, `POST /items/{id}/coverages`, `PATCH / DELETE /coverages/{id}`, `GET /items/{id}/claim-pack`, `GET /warranties`, `GET /returns`, `PATCH /returns/{item_id}` |
| Documents & extraction | `GET / POST /documents`, `GET / PATCH / DELETE /documents/{id}`, `GET /documents/{id}/download`, `POST /documents/{id}/process`, `POST /documents/{id}/extract`, `POST /documents/{id}/classify`, `GET /documents/{id}/extraction`, `POST /documents/{id}/confirm-extraction`, `POST /parse-invoice`, `POST /parse-invoice-text` |
| Subscriptions | `GET / POST /subscriptions`, `GET / PATCH / DELETE /subscriptions/{id}`, `POST /subscriptions/{id}/cancel` |
| Timeline & dashboard | `GET /timeline`, `GET /timeline/upcoming`, `GET /dashboard/summary`, `GET /system/status` |
| Notifications | `GET /notifications`, `PATCH /notifications/{id}/read`, `POST /notifications/read-all`, `GET / PATCH /notification-preferences` |
| Search, RAG & AI Copilot | `GET /search?q=...`, `POST /assistant/ask`, `GET /ai/conversations`, `GET / DELETE /ai/conversations/{id}`, `POST /ai/assistant/chat`, `POST /ai/document/classify`, `POST /ai/warranty/generate-claim`, `GET /ai/warranty/claims`, `POST /ai/subscription/analyze`, `GET /ai/deadlines/prioritized` |
| Insights | `GET /insights/overview`, `GET /insights/spending`, `GET /insights/warranties` |
| Jobs | `POST /jobs/run-reminders` (requires `X-CRON-SECRET`) |

## Local development

### Option A: PostgreSQL + pgvector with Docker (recommended)

```bash
cp .env.example .env
# Update .env with strong random JWT_SECRET_KEY and CRON_SECRET values
docker compose up -d db
```

### Option B: Local backend setup (PostgreSQL or explicit SQLite fallback)

```bash
cd backend
uv venv .venv --python 3.12
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"

# Configure DATABASE_URL in ../.env for PostgreSQL, OR set SQLite for local evaluation:
# PowerShell: $env:DATABASE_URL="sqlite:///./claimguard_dev.db"
# Bash:       export DATABASE_URL="sqlite:///./claimguard_dev.db"

.venv/Scripts/alembic upgrade head
.venv/Scripts/python scripts/seed_demo.py --reset
.venv/Scripts/uvicorn app.main:app --reload --port 8000
```

On macOS/Linux replace `.venv/Scripts/` with `.venv/bin/`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api`, `/health`, and `/ready` to `http://127.0.0.1:8000`.

### Demo account

Seed synthetic demo records relative to the current date:

```bash
cd backend
.venv/Scripts/python scripts/seed_demo.py --reset
```

Click **Try demo account** on `/login` to explore sample laptop component warranties (24m chassis, 12m battery expiring soon, 6m expired charger), an approaching shoe return deadline, a streaming trial charging within 72 hours, a cancelled trial, two processed invoices (including a 2-page PDF for page-level RAG citations), and pre-seeded notifications.

### Trigger reminders locally

```bash
curl -X POST http://127.0.0.1:8000/api/v1/jobs/run-reminders \
  -H "X-CRON-SECRET: $CRON_SECRET"
```

## Verification

```bash
# Backend
cd backend
.venv/Scripts/ruff check app scripts tests
.venv/Scripts/pytest -q

# Frontend
cd frontend
npm run typecheck
npm test
npm run build
```

## Optional integrations

| Variable | Behavior when blank |
|---|---|
| `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` | Deterministic regex pre-extraction for invoices; verbatim cited excerpts for document Q&A |
| `EMBEDDING_PROVIDER`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL` | Transparent keyword search fallback (`retrieval_mode: "keyword"`) |
| `EMAIL_PROVIDER` (`resend` or `smtp`) | In-app notifications remain active; outbound email reports disabled |
| `TESSERACT_CMD` / system `tesseract` | Text PDFs and pasted text work; image OCR returns a clear status error instead of crashing |
| `STORAGE_BACKEND` | Local private directory (`private_uploads/`); use private S3-compatible object storage before multi-instance production hosting |

## Security and privacy notes

- Every user-owned query and document download enforces authenticated `user_id` ownership (`404` on inaccessible IDs).
- Uploads validate file signatures, reject oversized files, strip path traversal characters, store originals outside any public web root, and deduplicate per user with SHA-256.
- Invoice parsing never creates purchases automatically; every extracted value carries source evidence and requires human review.
- RAG retrieval enforces `user_id` filtering in SQL before ranking, treats document contents as untrusted data, validates citations against retrieved chunks, and never mutates data.
- Production startup (`APP_ENV=production`) refuses placeholder/short secrets, SQLite database URLs, and wildcard CORS origins.
- Single-process rate limiting and local disk storage are marked with `shortcut:` comments in code; upgrade to Redis and private S3-compatible storage for multi-worker deployments.

## Deployment notes

- Do not deploy local filesystem storage or SQLite on ephemeral free-tier hosts. Use managed PostgreSQL (with `pgvector`) and private S3-compatible object storage.
- Configure `CLAIMGUARD_API_BASE_URL` and `CLAIMGUARD_CRON_SECRET` as GitHub repository secrets for `.github/workflows/daily-reminders.yml`.
- GitHub Actions cron schedules may fire late; database uniqueness guarantees idempotency across retries and overlapping runs.

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Asutosh Sahu.
