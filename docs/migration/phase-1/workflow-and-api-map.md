# Workflow and API Map

## 1. Primary user journeys

### Authentication and setup

1. User registers or logs in through `/api/auth/register` or `/api/auth/login`.
2. The backend creates or loads the owner and profile context and returns a session.
3. Setup collects profile fields, resumes/documents, and optional Gmail credentials.
4. Profile readiness checks required fields before application work starts.

### Job discovery and preparation

1. User saves a job URL or starts a career-site search.
2. The backend fetches job details, extracts questions, identifies ATS/source, and stores job links, descriptions, picks, and assessments.
3. The profile and resume workflow fills known answers, scores ATS fit, creates an optimized resume when requested, and records the selected resume.
4. The user reviews the job and candidate selection before a run starts.

### Application execution

1. `/api/apply-runs/start` validates profile readiness, creates one or more apply-run records, and starts browser workers.
2. The worker owns a customer-scoped browser session, reads the current page, maps fields, fills grounded answers, uploads the selected resume, and pauses for sign-in, ambiguity, required input, or review.
3. The dashboard reads `/api/apply-runs/dashboard`, `/api/stage-one/:id/monitor`, activity, logs, and screenshots.
4. The user can focus, pause, resume, continue, retry, upload a resume, approve a safe action, or stop a run.
5. Submission is only marked after a separate confirmation and proof path. Reports read the durable run and proof records.

### Gmail and recruiter operations

1. A profile registers and authorizes Gmail through the Gmail profile endpoints.
2. Sync stores profile-scoped thread/message metadata and review state.
3. Recruiter extraction links normalized contacts back to source messages.
4. Employer verification, drafting, and sending remain separately authorized actions with audit state.

### Legacy workflows

Dice, LinkedIn outreach/apply, Handshake, and company workflows remain callable through run and feature endpoints or direct Python CLI entry points. The migration must preserve their outputs and local state while the new agent layer is introduced.

## 2. API contract groups

| Contract group | Representative endpoints | State and side effects |
|---|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` | Creates/revokes sessions and establishes owner/profile context. |
| Profiles | `/api/profiles`, `/api/profile`, `/api/profile/readiness` | Reads/writes profile data, resume references, answers, and readiness. |
| Resumes/docs | `/api/resumes/*`, `/api/documents/*`, `/api/profile/job-resume/*`, `/api/resume-tailor/*` | Uploads files, selects defaults, stores tailored outputs, and may invoke models. |
| Jobs | `/api/jobs`, `/api/company-jobs`, `/api/handshake-jobs`, `/api/job-links`, `/api/career-site-searches/*`, `/api/job-picks/*` | Reads or starts provider searches, persists links/descriptions/picks/assessments. |
| Apply runs | `/api/apply-runs/*`, `/api/stage-one/*`, `/api/flow/*` | Starts child workers, changes run state, controls browsers, stores decisions and receipts. |
| Monitoring | `/api/status`, `/api/activity`, `/api/errors`, `/api/logs/:feature`, `/api/stream/:feature`, monitor screenshot routes | Reads live and historical state. Must redact sensitive values. |
| Gmail | `/api/gmail-profiles/*`, `/api/gmail-inbox/*`, `/api/gmail-recruiters/*` | OAuth state, sync, extraction, and review side effects. |
| Reports | `/api/reports/daily`, `/api/reports/analyze-evidence`, `/api/reports/runs/:id/screenshot`, `/api/reports/remove` | Reads durable evidence, may upload/analyze screenshots, removes report artifacts. |
| Company workflow | `/api/companies/*/workflow/*`, `/api/company-workflows`, `/api/workflow/*` | Maintains long-lived company threads, playbooks, screenshots, and pause/recovery state. |
| Legacy services | `/api/run/:feature`, `/api/stop/:feature`, `/api/dice/session`, `/api/linkedin-*`, `/api/recruiters`, `/api/stats` | Starts or reads Python-backed legacy operations and their result files. |

## 3. Agent boundary proposed by Phase 1 evidence

The future main agent should own intent, plan, run context, delegation, checkpointing, and final user-visible status. Focused sub-agents or tools should own:

- discovery and job normalization
- eligibility and relevance evaluation
- profile, answer, and resume preparation
- browser application and form interaction
- Gmail sync, recruiter extraction, and employer verification
- submission proof and reporting

The main agent must call these through typed contracts. Browser actions, credential operations, sending, and final submission remain guarded capabilities rather than unrestricted model tools.

## 4. Contract capture required before replacement

- Record request, response, status, and error shapes for every endpoint used by the frontend.
- Capture stream event names and reconnect behavior.
- Record idempotency behavior for start, retry, resume, upload, Gmail sync, and send operations.
- Record ownership checks and admin-only operations.
- Record which calls are read-only, which mutate durable data, and which can affect external systems.
