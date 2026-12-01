# Data Preservation and Migration Rules

## 1. Data classes

| Class | Examples | Required treatment |
|---|---|---|
| Identity and access | users, profiles, auth sessions, profile UIDs, roles, statuses | Preserve ownership links and session invalidation semantics. Never migrate password or session secrets into logs or task descriptions. |
| Candidate materials | resumes, documents, profile `data_json`, tailored resume history and files | Preserve file bytes, relative/absolute path mapping, selected defaults, and profile ownership. Verify files before switching references. |
| Job intelligence | jobs, job links, descriptions, fields, picks, assessments, resume preps | Preserve provider/source, canonical URL, job identity, scores, rejection reasons, question payloads, and customer scope. |
| Application execution | apply runs, company threads, run events, decisions, budgets, page observations, screenshots, proofs, recovery state | Preserve run IDs, state transitions, evidence, approval history, page revisions, and restart behavior. Never collapse proposed or paused state into success. |
| Communication | Gmail profiles, connection states, threads, actions, recruiters, outreach records | Preserve provider thread/message IDs, profile ownership, authorization state, action status, and source evidence. Do not copy raw message content unless the retention policy permits it. |
| Legacy results | Dice/LinkedIn/Handshake CSV or SQLite-derived history, service runs/events/files | Import or compatibility-read existing history before enabling writes from the new runtime. |
| Configuration | tracked `config/` JSON, `.env` names, model/provider settings, feature flags | Version control non-secret reference data. Load secret values only at runtime from the existing environment or an approved secret store. |

## 2. Identifier and ownership rules

1. Existing primary keys and provider identifiers are immutable migration keys.
2. Profile `id`, `uid`, and normalized email must remain linked. Email normalization must not merge two profiles without an explicit review.
3. Every job, run, file, Gmail object, answer, credential reference, and browser state must retain a profile/customer owner where one exists.
4. Job URLs remain canonicalized exactly once. Keep the original URL in metadata when normalization changes the lookup URL.
5. Run IDs and batch/session IDs remain traceable from API response to worker process, browser tab, screenshots, logs, decisions, and final proof.
6. Provider thread IDs and message IDs remain separate from local database IDs.

## 3. Migration strategy

### Stage A — Read-only inventory

- Copy a representative database and `data/` tree into an isolated test root.
- Enumerate tables from `sqlite_master`, columns from `PRAGMA table_info`, indexes, foreign keys, row counts, and nullability.
- Discover runtime-created tables by starting the backend in the isolated root and exercising initialization paths.
- Generate a manifest of files with type, size, checksum, owner, and referenced database row.
- Record only credential metadata such as source, type, status, and path. Never include credential values.

### Stage B — Compatibility layer

- Let the ADK runtime read the existing records through repository/service adapters.
- Keep legacy writers active while shadowing the new agent's decisions and tool calls.
- Compare old and new outputs for the same synthetic inputs before switching authority.

### Stage C — Controlled write migration

- Migrate one profile and one synthetic or low-risk job first.
- Write new records transactionally with an idempotency key and source-runtime marker.
- Preserve old records until parity and rollback checks pass.
- Enable production writes only behind a feature flag and explicit approval gate.

### Stage D — Cutover and rollback

- Quiesce new work, snapshot the database and file manifest, and record the last legacy run ID.
- Enable the ADK runtime for a bounded cohort in shadow or read-only mode first.
- Roll back by restoring the snapshot and re-enabling the legacy runtime. No rollback may require reconstructing secrets from logs or prompts.

## 4. Integrity checks

Before and after each migration, compare:

- row counts by table and profile
- primary-key and provider-ID sets
- job URL and application-run sets
- file checksums and path mappings
- profile, resume, answer, and recruiter ownership
- Gmail thread/message identity and authorization state
- counts of submitted, paused, waiting, failed, and stopped runs
- approval, decision, screenshot, and submission-proof relationships

## 5. Secret and privacy rules

- `.env`, OAuth client files, refresh tokens, passwords, browser profiles, resumes, screenshots, message bodies, and local databases remain outside Git and Asana.
- Agent prompts receive only the minimum profile-scoped context needed for a decision. Credential values and secret-labeled answers are excluded by default.
- Logs store provider names, operation IDs, redacted error classes, and safe timing data instead of tokens or passwords.
- Exports and test fixtures use synthetic identities and fake provider IDs.
- Destructive deletion, retention changes, or external sends require an explicit user-controlled operation and an audit record.
