# ClaimGuard

> **Live release (`v1.0.0`):** https://myclaimguard.vercel.app

ClaimGuard is a personal purchase, warranty, document, return-window, and subscription protection platform built with **FastAPI**, **SQLAlchemy 2.x**, **Alembic**, **PostgreSQL + pgvector** (with SQLite fallback for easy local dev), and **React + TypeScript + Tailwind CSS**.

Every date, remaining-day calculation, currency amount (stored as integer paise), and reminder dispatch is handled by deterministic backend logic. Optional OCR, Groq AI extraction, embeddings, and email providers sit behind replaceable interfaces so the app works offline without external API keys.

---

## Features

- **Dashboard** — Above-the-fold deadline timeline (returns, warranties, subscriptions), clickable KPI strip, recent purchases, setup checklist, and 72-hour trial alerts.
- **Purchase vault & details** — Track receipts, brands, merchants, invoice/serial numbers (with copy buttons), return windows, notes, and linked documents. Add purchases via invoice upload, pasted text, or progressive-disclosure manual entry.
- **Multi-part component warranties** — Attach independent coverages per product (e.g., laptop chassis 24m, battery 12m, charger 6m) using calendar-month arithmetic (clamping Jan 31 + 1 month → Feb 28/29), visual progress bars, and inline edit modals.
- **Returns & Warranties** — Unified horizontal filter toolbar with custom status dropdown, search, and clear empty states.
- **Subscriptions & free trials** — Compact spend summary strip (Monthly Spend, Annualized Spend, Active & Trials), status filter tabs (`Active`, `Trials`, `Cancelled / Expired`, `All`), past-due `Check renewal` handling with quick **Mark renewed**, custom theme-aware `DateTimePicker`, full **Edit subscription** modal, cancellation links, and duplicate analysis.
- **Documents library** — Full-width library with clickable stat-filter cards (`Total stored`, `Searchable`, `Needs review`, `Failed`), drag-and-drop upload with real percentage progress feedback (`5% → 100%`), scanned PDF/image Vision OCR support, image thumbnails, linked-purchase picker, split Preview/Review modal with zoom (`50%`–`250%`), rename/type/notes editing, multi-select & bulk delete, and a collapsible slide-over **Ask documents** drawer with citations.
- **AI Assistant & Insights** — Full-height split-pane AI Copilot with saved conversation history, plus Insights featuring the explainable Purchase Protection Score, Weekly Protection Report, and Recharts spending/warranty breakdowns.
- **Notifications & Settings** — In-app inbox (`All` / `Unread` filters, mark all read), profile & currency/timezone preferences, reminder schedules, password update, CSV/JSON account export, clear data, and account deletion.
- **Light & Dark modes** — Warm off-white/cream light theme and lifted matte charcoal dark theme with accessible contrast and mobile drawer navigation.

---

## Quick Start (from GitHub ZIP or Clone)

You can run ClaimGuard from scratch either by **downloading the ZIP from GitHub** or by **cloning the repository**. Both give you the complete source code, database migrations, and configuration templates.

### Prerequisites

| Tool | Required? | Notes |
|---|---|---|
| **Python 3.11+** (3.12 recommended) | Yes | Make sure **"Add Python to PATH"** is checked on Windows |
| **Node.js 20+** and **npm** | Yes | Required for the React + Vite frontend |
| **Git** | Optional | Only needed if cloning instead of downloading the ZIP |
| **Docker Desktop** | Optional | Only needed if running PostgreSQL + `pgvector` locally |
| **Tesseract OCR** | Optional | Only needed to extract text from scanned JPG/PNG/WebP images |
| **Groq API key** | Optional | Enables AI invoice parsing, document Q&A, Copilot, and claim drafts |

---

### Step 1: Get the project files

**Option A — Download ZIP (easiest for new users)**

1. Open `https://github.com/asutoshsahu-dev/ClaimGuard`.
2. Click **Code → Download ZIP**.
3. Extract the ZIP to a folder (for example `C:\Projects\ClaimGuard` or `~/Projects/ClaimGuard`).
4. Open a terminal inside the extracted `ClaimGuard` folder.

**Option B — Clone with Git (recommended if restoring on a new machine)**

```bash
git clone https://github.com/asutoshsahu-dev/ClaimGuard.git
cd ClaimGuard
```

---

### Step 2: Create your `.env` file

Copy `.env.example` to `.env` in the repository root.

**Windows (PowerShell):**

```powershell
Copy-Item .env.example .env
```

**macOS / Linux (Bash):**

```bash
cp .env.example .env
```

Open `.env` and update these values:

1. Generate two strong random secrets and paste them into `JWT_SECRET_KEY` and `CRON_SECRET`:
   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```
2. *(Optional — AI features)* Uncomment and fill in your Groq key (backend-only — never put it in `frontend/`):
   ```env
   GROQ_API_KEY=your_groq_api_key_here
   GROQ_BASE_URL=https://api.groq.com/openai/v1
   GROQ_MODEL=openai/gpt-oss-120b
   ```
3. *(Choose your database in Step 3 below.)*
   - For **SQLite** (no Docker needed), set:
     ```env
     DATABASE_URL=sqlite:///./claimguard_dev.db
     ```
   - For **PostgreSQL + pgvector** (Docker), leave the default:
     ```env
     DATABASE_URL=postgresql+psycopg://claimguard:claimguard@localhost:5432/claimguard
     ```

> **Never commit `.env`** or share it publicly. It is already listed in `.gitignore`.

---

### Step 3: Set up and start the Backend

Open a terminal inside `ClaimGuard/backend`.

#### If using Docker PostgreSQL + pgvector (optional, recommended for full vector search)

From the repository **root** folder first:

```bash
docker compose up -d db
```

> Note: `docker-compose.yml` runs `db` (PostgreSQL 16 + `pgvector`). The `backend` container in `docker-compose.yml` references `.env.example`, so running the backend locally via the commands below ensures your private `.env` (including `GROQ_API_KEY`) is loaded directly.

#### Create the virtual environment, install dependencies, run migrations, and start the API

**Windows (PowerShell):**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"

# If you didn't set SQLite in .env, you can pass it for this session:
# $env:DATABASE_URL="sqlite:///./claimguard_dev.db"

.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

**macOS / Linux (Bash):**

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -e ".[dev]"

# If you didn't set SQLite in .env, you can pass it for this session:
# export DATABASE_URL="sqlite:///./claimguard_dev.db"

.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --reload --port 8000
```

*(Using `uv` instead of `pip`? Run `uv venv .venv --python 3.12` and `uv pip install --python .venv/Scripts/python.exe -e ".[dev]"` on Windows or `.venv/bin/python` on macOS/Linux.)*

Leave this terminal running. The API is now available at `http://127.0.0.1:8000`.

---

### Step 4: Set up and start the Frontend

Open a **second terminal** inside `ClaimGuard/frontend`:

```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** in your browser. Vite automatically proxies `/api`, `/health`, and `/ready` to `http://127.0.0.1:8000`.

---

### Step 5: Verify everything works

1. Check backend health: open `http://127.0.0.1:8000/health` (JSON response includes `"status": "ok"` and active feature flags such as `llm_enabled`).
2. Check interactive API docs: open `http://127.0.0.1:8000/docs`.
3. Open `http://localhost:5173`, click **Create account**, and register your first user account. (No pre-seeded demo account is included.)

---

## Reinstalling & Protecting Your Data If You Lose Your Computer

GitHub stores **all project code**, **Alembic database migrations**, **frontend files**, **tests**, and **CI workflows**. If your local machine is lost or wiped, following Steps 1–5 above rebuilds the exact application cleanly.

### What is NOT stored on GitHub (by design, for security)

| Item | Why it's excluded | How to back it up |
|---|---|---|
| `.env` | Contains secret keys (`GROQ_API_KEY`, `JWT_SECRET_KEY`, `CRON_SECRET`) | Store values in a password manager |
| `backend/claimguard_dev.db` | Your local SQLite database with personal records | Use **Settings → Data & Account → Export CSV / JSON** regularly, or copy the `.db` file to private backup storage |
| `backend/private_uploads/` | Your private uploaded PDFs and receipt images | Back up this folder privately (or use private S3-compatible object storage in production) |
| `backend/.venv/` and `frontend/node_modules/` | Machine-specific packages | Rebuilt automatically by `pip install` and `npm install` |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Connection refused` on port `5432` during `alembic upgrade head` | Either start PostgreSQL (`docker compose up -d db`) or set `DATABASE_URL=sqlite:///./claimguard_dev.db` in `.env` |
| `Address already in use` on port `8000` or `5173` | Stop the other server or pass `--port 8001` (backend) / `--port 5174` (frontend) |
| `python` not recognized on Windows | Reinstall Python 3.12 with **Add Python to PATH** checked, then reopen your terminal |
| PowerShell blocks `Activate.ps1` | Skip activating! Call `.\.venv\Scripts\python.exe`, `.\.venv\Scripts\alembic.exe`, and `.\.venv\Scripts\uvicorn.exe` directly as shown above |
| Changes to `.env` (like adding `GROQ_API_KEY`) don't take effect | Stop and restart the Uvicorn backend terminal |
| Scanned PDF or image says text could not be read | Configure `LLM_VISION_MODEL` / `GROQ_VISION_MODEL` (e.g. `qwen/qwen3.8-27b`) for serverless Vision OCR, or install Tesseract locally (`TESSERACT_CMD`). Text-based PDFs and pasted text work offline |
| Embedded PDF preview looks blank | Click **Download** in the Preview modal header to open the PDF directly |

---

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

---

## Project structure

```text
ClaimGuard/
├── CLAIMGUARD_AI_BUILD_BLUEPRINT.md      # Product & engineering specification
├── LICENSE                               # MIT License
├── README.md                             # Setup, recovery & architecture guide
├── .env.example                          # Documented environment placeholders
├── .gitignore
├── docker-compose.yml                    # Local PostgreSQL 16 + pgvector + backend
├── .github/workflows/
│   ├── ci.yml                            # Ruff, Alembic, pytest, tsc, Vitest, Vite build
│   └── daily-reminders.yml               # Scheduled reminder trigger (09:00 IST)
├── backend/
│   ├── Dockerfile
│   ├── pyproject.toml                    # Dependencies, pytest, and ruff config
│   ├── alembic.ini
│   ├── alembic/versions/
│   │   ├── 0001_initial_schema.py        # Core relational + pgvector + FTS schema
│   │   ├── 0002_ai_copilot_insights.py   # AI conversations, messages & claims
│   │   ├── 0003_user_preferences.py      # Default currency & in-app alert toggle
│   │   └── 0004_document_notes.py        # Optional document notes column
│   ├── app/
│   │   ├── main.py                       # FastAPI app, CORS, request ID, security headers
│   │   ├── config.py                     # Settings & production startup guards
│   │   ├── database.py                   # SQLAlchemy 2.x engine & session factory
│   │   ├── dependencies.py               # Bearer JWT & X-CRON-SECRET dependencies
│   │   ├── errors.py                     # Unified JSON error contract
│   │   ├── models.py                     # 15 ORM models & constraints
│   │   ├── schemas.py                    # Pydantic v2 request/response contracts
│   │   ├── integrations/
│   │   │   ├── storage.py                # Private local storage backend (S3 hook point)
│   │   │   ├── llm.py                    # Groq/OpenAI-compatible extractor + regex fallback
│   │   │   ├── embeddings.py             # Embedding provider + disabled fallback
│   │   │   └── email.py                  # Resend / SMTP / disabled adapters
│   │   ├── services/
│   │   │   ├── auth_service.py           # Argon2id, JWT, refresh tokens, rate limiter
│   │   │   ├── date_service.py           # Calendar-month math, urgency, INR formatting
│   │   │   ├── purchase_service.py       # Transactional items/coverages + idempotency
│   │   │   ├── invoice_pipeline.py       # Signature checks, SHA-256, pypdf, OCR, chunking
│   │   │   ├── timeline_service.py       # Unified deadline timeline & dashboard KPIs
│   │   │   ├── reminder_service.py       # Idempotent scanner & transactional outbox
│   │   │   ├── claim_pack_service.py     # Grounded email draft with placeholders
│   │   │   ├── rag_service.py            # User-scoped hybrid/keyword search & Q&A
│   │   │   └── ai/
│   │   │       ├── groq_client.py            # Centralized Groq client (retries, fallback)
│   │   │       ├── document_classifier.py    # 8-type auto classification + heuristics
│   │   │       ├── document_assistant.py     # Hardened AI Copilot + saved conversations
│   │   │       ├── warranty_claim_generator.py # Grounded claim draft builder + history
│   │   │       ├── subscription_analyzer.py  # Cost math, 7d trials, duplicate detection
│   │   │       ├── deadline_intelligence.py  # Deterministic 0-100 priority scoring
│   │   │       └── protection_report.py      # Protection score & weekly protection report
│   │   └── routers/
│   │       ├── health.py                 # /health, /ready
│   │       ├── auth.py                   # /api/v1/auth/*
│   │       ├── items.py                  # /api/v1/items/*, coverages, claim-pack
│   │       ├── coverages.py              # /api/v1/coverages/*
│   │       ├── documents.py              # /api/v1/documents/*, /parse-invoice*
│   │       ├── subscriptions.py          # /api/v1/subscriptions/*
│   │       ├── timeline.py               # /api/v1/timeline, /dashboard/*
│   │       ├── notifications.py          # /api/v1/notifications/*, preferences
│   │       ├── assistant.py              # /api/v1/search, /assistant/ask
│   │       ├── ai.py                     # /api/v1/ai/*
│   │       ├── coverage.py               # /api/v1/warranties, /returns, /system/status
│   │       ├── insights.py               # /api/v1/insights/*
│   │       └── jobs.py                   # /api/v1/jobs/run-reminders
│   ├── scripts/run_reminders.py          # Local CLI wrapper for reminder job
│   └── tests/                            # 29 pytest checks across 14 modules
└── frontend/
    ├── package.json
    ├── index.html                        # Pre-paint theme initializer & metadata
    ├── vite.config.ts
    ├── vitest.config.ts
    ├── tsconfig.json
    └── src/
        ├── main.tsx
        ├── index.css                     # Light/dark tokens, animations, IBM Plex fonts
        ├── app/
        │   ├── App.tsx                   # Protected routes & router config
        │   └── AuthContext.tsx
        ├── api/
        │   ├── client.ts                 # Typed REST client with ApiError
        │   └── types.ts
        ├── lib/format.ts                 # Currency/paise, dates, relative time helpers
        ├── components/
        │   ├── ui.tsx                    # Accessible UI primitives & ConfirmDialog
        │   ├── Layout.tsx                # Shared sidebar shell & mobile drawer
        │   ├── DateTimePicker.tsx        # Custom theme-aware date/time popover
        │   ├── DocumentPreviewModal.tsx  # Split preview/zoom & editable metadata modal
        │   ├── documentMeta.ts           # Shared document-type definitions
        │   ├── ProtectionAnalytics.tsx   # Protection Score & Weekly Protection Report
        │   └── UploadFeedback.tsx        # Animated upload bar, toasts & warning copy
        ├── pages/                        # 13 routed application pages
        └── test/                         # 18 Vitest + React Testing Library checks
```

---

## API overview

All application routes are prefixed with `/api/v1`. Operational probes sit at `/health` and `/ready`. Interactive OpenAPI docs are served at `/docs`.

| Area | Endpoints |
|---|---|
| Auth & Account | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET / PATCH / DELETE /auth/me`, `POST /auth/change-password`, `GET /auth/me/export?format=json\|csv`, `POST /auth/me/clear-data` |
| Purchases & Warranties | `GET / POST /items`, `GET / PATCH / DELETE /items/{id}`, `POST /items/{id}/coverages`, `PATCH / DELETE /coverages/{id}`, `GET /items/{id}/claim-pack`, `GET /warranties`, `GET /returns`, `PATCH /returns/{item_id}` |
| Documents & Extraction | `GET / POST /documents` (supports optional `item_id` form field), `GET / PATCH / DELETE /documents/{id}` (rename, type, `item_id`, `notes`, `processing_status`), `GET /documents/{id}/preview`, `GET /documents/{id}/download`, `POST /documents/{id}/process`, `POST /documents/{id}/extract`, `POST /documents/{id}/classify`, `GET /documents/{id}/extraction`, `POST /documents/{id}/confirm-extraction`, `POST /parse-invoice`, `POST /parse-invoice-text` |
| Subscriptions | `GET / POST /subscriptions`, `GET / PATCH / DELETE /subscriptions/{id}`, `POST /subscriptions/{id}/cancel` |
| Timeline & Dashboard | `GET /timeline`, `GET /timeline/upcoming`, `GET /dashboard/summary`, `GET /dashboard/protection-overview`, `GET /system/status` |
| Notifications | `GET /notifications`, `PATCH /notifications/{id}/read`, `POST /notifications/read-all`, `GET / PATCH /notification-preferences` |
| Search, RAG & AI Copilot | `GET /search?q=...`, `POST /assistant/ask`, `GET /ai/conversations`, `GET / DELETE /ai/conversations/{id}`, `POST /ai/assistant/chat`, `POST /ai/document/classify`, `POST /ai/warranty/generate-claim`, `GET /ai/warranty/claims`, `POST /ai/subscription/analyze`, `GET /ai/deadlines/prioritized` |
| Insights | `GET /insights/overview`, `GET /insights/spending`, `GET /insights/warranties` |
| Jobs | `POST /jobs/run-reminders` (requires `X-CRON-SECRET`) |

---

## Hybrid RAG & Evaluation Scorecard

ClaimGuard retrieves evidence strictly scoped to the authenticated user (`DocumentChunk.user_id` and `Document.user_id` filtered in SQL before ranking) using **Hybrid BM25 + Vector Search fused with Reciprocal Rank Fusion (RRF)**:

- **Lexical ranker (`BM25Index`)**: Okapi BM25 (`k1=1.5`, `b=0.75`) with smoothed IDF, lightweight stemming, domain synonym concepts, exact invoice/serial identifier matching, and trigram + sequence-ratio OCR typo matching.
- **Dense vector ranker**:
  - **Production PostgreSQL**: Configured OpenAI-compatible embeddings queried via `pgvector` cosine distance (`<=>`) (`retrieval_engine: "pgvector+bm25_rrf"`).
  - **Offline / SQLite default**: Deterministic L2-normalized 256-dim local dense vectors combining word, stem, concept, bigram, and character 3/4-gram hashed features stored in `document_chunks.embedding` (`retrieval_engine: "local_vector+bm25_rrf"`).
- **Fusion & abstention**: Weighted RRF (`k=60`, `w_bm25=0.55`, `w_vec=0.45`) with explicit identifier matching and specific-entity abstention gates so out-of-corpus queries and missing invoice IDs return `insufficient_evidence: true` instead of unrelated documents.
- **Faithfulness & guardrails**: Deterministic numeric/claim grounding checks (`compute_faithfulness_metrics`), prompt-injection refusal, and zero cross-user leakage.

### Latest Measured Scorecard (`claimguard-rag-eval-v1`)

Generated by `python backend/scripts/eval_rag.py` over 12 multi-page style purchase/warranty/return/subscription documents (11 Alice + 1 private Bob isolation doc) and 19 evaluation queries (15 positive including exact IDs, component warranties, return windows, exclusions, OCR typos, paraphrases; 4 negative including abstentions, prompt injection, and cross-user isolation), with 3 warmup + 15 timed iterations per query:

| Mode | Hit@1 | Hit@3 | Recall@3 | MRR | OCR Typo Hit@3 | Abstention | Faithfulness | Numeric Grounding | Leak Rate | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BM25 only | 100.0% | 100.0% | 100.0% | 1.000 | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 1.508 | 2.468 |
| Vector only (256d) | 80.0% | 80.0% | 80.0% | 0.800 | 50.0% | 100.0% | 80.0% | 100.0% | 0.0% | 1.559 | 2.258 |
| **Hybrid RRF (default)** | 100.0% | 100.0% | 100.0% | 1.000 | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 2.778 | 3.924 |

Notes:
- Full per-query JSON output is saved in [`docs/rag-eval-scorecard.json`](docs/rag-eval-scorecard.json).
- These offline numbers use deterministic extractive answers (no external LLM) and the local 256-dim vector embedder (`local_hash_dense_256d`). On this compact 12-document corpus, BM25 with OCR fuzzy gating matches Hybrid RRF on accuracy, while Hybrid RRF adds dense vector ranking at ~+1.27 ms p50 (`p95 = 3.924 ms`).
- Reproduce locally:
  ```bash
  python backend/scripts/eval_rag.py
  ```

---

## Verification & tests

**Windows (PowerShell):**

```powershell
# Backend (29 tests across 14 modules)
cd backend
.\.venv\Scripts\ruff.exe check app scripts tests
.\.venv\Scripts\pytest.exe -q

# Frontend (18 tests)
cd ..\frontend
npm run typecheck
npm test
npm run build
```

**macOS / Linux (Bash):**

```bash
# Backend
cd backend
.venv/bin/ruff check app scripts tests
.venv/bin/pytest -q

# Frontend
cd ../frontend
npm run typecheck
npm test
npm run build
```

### Trigger reminders locally

```bash
curl -X POST http://127.0.0.1:8000/api/v1/jobs/run-reminders \
  -H "X-CRON-SECRET: $CRON_SECRET"
```

---

## Optional integrations

| Variable | Behavior when blank |
|---|---|
| `GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_MODEL`, `GROQ_VISION_MODEL`, `GROQ_FALLBACK_MODEL` | Falls back to `LLM_*` settings if set, or deterministic regex/keyword extraction offline |
| `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_VISION_MODEL` | Generic OpenAI-compatible provider (plus multimodal Vision OCR for scanned PDFs/images) when `GROQ_*` are blank; offline fallback when blank |
| `EMBEDDING_PROVIDER`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL` | Transparent keyword search fallback (`retrieval_mode: "keyword"`) |
| `EMAIL_PROVIDER` (`resend` or `smtp`) | In-app notifications remain active; outbound email reminders report disabled |
| `TESSERACT_CMD` / system `tesseract` | Optional local OCR fallback when Vision OCR isn't set; text PDFs and pasted text work offline |
| `STORAGE_BACKEND` | Local private directory (`private_uploads/`) in dev, or `vercel_blob` (private Vercel Blob) in serverless production |

---

## Security & deployment notes

- Every user-owned query, document preview/download, and PATCH enforces authenticated `user_id` ownership (`404` on inaccessible IDs).
- Uploads validate file signatures, reject oversized files, strip path traversal characters, store originals outside any public web root, and deduplicate per user with SHA-256.
- Invoice parsing never creates purchases automatically; extracted fields carry source evidence and require human review.
- RAG retrieval enforces `user_id` filtering in SQL before ranking, treats document contents as untrusted data, validates citations against retrieved chunks, and never mutates data.
- Production startup (`APP_ENV=production`) refuses placeholder/short secrets, SQLite database URLs, and wildcard CORS origins.
- Do not deploy local filesystem storage or SQLite on ephemeral hosts. Use managed PostgreSQL (with `pgvector`) and private S3-compatible object storage.
- Configure `CLAIMGUARD_API_BASE_URL` and `CLAIMGUARD_CRON_SECRET` as GitHub repository secrets for `.github/workflows/daily-reminders.yml`.

---

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Asutosh Sahu.
