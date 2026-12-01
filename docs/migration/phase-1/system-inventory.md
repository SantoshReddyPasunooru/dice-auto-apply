# Current System Inventory

## 1. Product boundary

The repository contains a current Company Apply dashboard plus legacy CLI workflows.

| Boundary | Current implementation | Migration implication |
|---|---|---|
| Web UI | React 19, Vite, React Router, REST client in `frontend/src/api/client.js` | Preserve route behavior, auth state, loading/error states, and customer/job forms. |
| HTTP API | Node 20+ Express app in `backend/src`, mounted under `/api` | Keep endpoint contracts stable or introduce a versioned adapter before changing consumers. |
| Persistence | SQLite at `backend/data/app.db`, base schema in `backend/src/db/schema.sql`, runtime tables created by services | Inventory both schema.sql and service-created tables before any data migration. |
| Browser automation | Playwright/CDP helpers, `playwright-cli`, dedicated customer Chrome profiles, worker processes | ADK tools must be serialized through browser ownership and current-page verification. |
| Python workers | `automation/dice`, `company`, `linkedin`, `handshake`, `gmail`, `resume`, and shared helpers | Keep subprocess contracts and profile-scoped filesystem behavior until adapters are tested. |
| Model providers | Ollama local endpoints and optional OpenRouter model calls | Preserve provider fallback, model selection, budgets, timeouts, redaction, and opt-in live tests. |
| Mail | Gmail OAuth profiles, inbox sync, recruiter extraction, employer verification, drafts/sending in Python and Node services | Preserve per-profile OAuth state, provider IDs, thread identity, and send controls. |
| External job sources | Dice, company career sites and ATS families, LinkedIn, Handshake, Apify career-site actor | Maintain source-specific filters, deduplication, ATS routing, and application URLs. |

## 2. Runtime entry points

### Frontend

The UI includes authentication, setup, profiles, profile detail, dashboard, company apply, reports, resume tailoring, Gmail/inbox/recruiter views, Dice, LinkedIn, Handshake, and settings-oriented flows. Pages call the REST client and use profile email, job URL, run ID, and dates as primary context.

### Backend

`backend/src/server.js` starts the HTTP server and `backend/src/app.js` assembles middleware and routes. `backend/src/routes/api.js` applies authentication after public register/login/logout/me endpoints and exposes these API groups:

- auth and profile readiness
- profile, resume, document, answer, and application-password management
- Gmail profile authorization, inbox sync, recruiter extraction, and employer verification
- career-site search, jobs, job links, job picks, resume preparation, and reports
- apply-run start, dashboard, pause, resume, retry, upload, screenshot, and submission proof
- company workflows, ATS form replay, browser sessions, and live monitoring
- legacy Dice, LinkedIn, Handshake, recruiter, run, status, activity, error, log, and stream endpoints

### Workers and background state

Apply, stage-one, screenshot, automatic-application, Gmail sync, resume tailoring, recruiter extraction, and career-site search can spawn child processes or Python subprocesses. Many services create state tables lazily, so a clean schema dump cannot be treated as the complete database contract.

## 3. Storage inventory

### SQLite domain groups

The base schema contains users and sessions, profiles and resumes, generic service runs/events/files, jobs by source, recruiters, Gmail threads/actions, LinkedIn and Dice/Handshake records, company sessions/jobs, resume-tailor history, connection states, credential references, form families, application answers, job links and descriptions, job assessments and picks, company application threads, apply runs, submission proofs, and profile embeddings.

Runtime services additionally create tables for workflow questions and receipts, application decisions and budgets, browser workers, page observations and issues, screenshot/capture state, answer resolution caches, scoped answers, employer account state, automatic application progress, and other recovery state. These tables require an explicit inventory query during migration implementation.

### Filesystem data

The project root `data/` is gitignored and contains profiles, resumes, documents, local credential files, job history, user-scoped directories, logs, browser profiles, screenshots, and backups. `config/` contains reference data tracked in Git, including company data, saved filters, custom answers, and applicable companies. The backend resolves these paths through `DICE_PROJECT_ROOT`, `DICE_DB_PATH`, `config.dataDir`, and `config.configDir`.

## 4. Integration and credential inventory

Credential names and provider roles are known. Values are intentionally excluded.

| Integration | Current role | Credential or state boundary |
|---|---|---|
| Dice | Login, search, Easy Apply, applied history | `.env`, profile data, browser session, local history |
| Gmail | OAuth registration, refresh, inbox sync, recruiter and employer verification, sending | OAuth client file and profile-scoped token state |
| Ollama | Local text/vision/model fallback | local URL and model name |
| OpenRouter | Optional model and vision provider | `OPENROUTER_API_KEY`, model settings |
| Apify | Career-site search provider | `APIFY_TOKEN` |
| Chrome/Playwright/CDP | Browser profile, tabs, uploads, screenshots, page state | local browser profiles and process/session IDs |
| ATS/company sites | Login or application interactions | employer credentials and browser session state |

## 5. Non-negotiable invariants

1. Every customer-owned record remains scoped to its profile/customer identity.
2. Job URLs, provider IDs, run IDs, thread IDs, file paths, and timestamps remain traceable across the migration.
3. A model proposal is never treated as an executed browser action without independent verification.
4. Human approval, pause, resume, retry, and no-submit safeguards remain enforced.
5. Secrets are loaded at runtime and redacted from logs, prompts, screenshots, exports, and user-facing diagnostics.
6. Legacy Python workflows remain callable until their ADK adapters pass parity tests.

## 6. Discovery gaps to close in Phase 2

- Produce a runtime SQLite table inventory from a representative database, including lazy-created tables.
- Capture JSON shapes for every frontend API call and streaming endpoint.
- Record provider-specific OAuth scopes, refresh behavior, and token file locations without copying values.
- Establish a fixture set for one synthetic customer, one job, one application run, one Gmail thread, one resume, and one paused browser state.
