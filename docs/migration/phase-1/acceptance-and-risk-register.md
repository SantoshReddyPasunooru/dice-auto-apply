# Acceptance Criteria and Risk Register

## 1. Phase 1 acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-01 | Frontend, backend, Python workers, storage, providers, and tests are inventoried. | `system-inventory.md` and repository file inventory. | Met |
| AC-02 | Main user journeys and API contract groups are mapped from auth through application proof and reporting. | `workflow-and-api-map.md`. | Met |
| AC-03 | Base-schema and runtime-created SQLite state are both called out for discovery. | `system-inventory.md`, `data-preservation-and-migration.md`. | Met |
| AC-04 | Data classes, ownership keys, provider identifiers, files, and rollback rules are defined. | `data-preservation-and-migration.md`. | Met |
| AC-05 | Secret values and customer data are explicitly excluded from migration artifacts. | Preservation contract and privacy rules. | Met |
| AC-06 | A representative isolated migration fixture and runtime table manifest are produced. | Phase 2 prerequisite. | Pending |
| AC-07 | Every frontend API call has captured request/response/error fixtures and ownership classification. | Phase 2 prerequisite. | Pending |
| AC-08 | Synthetic parity tests cover read, write, pause, resume, retry, approval, proof, and rollback behavior. | Phase 2/3 validation output. | Pending |
| AC-09 | Backup restore and file-manifest verification succeed before any production cutover. | Phase 6 migration rehearsal. | Pending |

## 2. Risk register

| Risk | Impact | Likelihood | Mitigation | Owner / gate |
|---|---|---:|---|---|
| Lazy-created SQLite tables are missed by a schema-only migration. | Lost decisions, recovery, or monitoring state. | High | Inventory `sqlite_master` before and after service initialization and add schema ownership tests. | Data migration gate |
| Profile ownership is lost or emails are merged incorrectly. | Cross-customer data exposure or wrong applications. | Medium | Preserve numeric IDs and UIDs, require profile-scoped adapters, and compare ownership sets before cutover. | Data and security gate |
| Browser state is resumed against a changed page. | Wrong field mutation or unsafe submission. | High | Preserve page revisions, current-page verification, browser ownership, action budgets, and approval gates. | Backend parity gate |
| Model output bypasses existing safety controls. | Incorrect answers or unintended application submission. | High | Models return typed candidates only. Independent verification and human approval remain mandatory. | Agent architecture gate |
| Gmail token or employer credential state is not portable. | Lost mailbox access or repeated sign-in. | Medium | Keep provider IDs and token source metadata, test refresh/revoke/identity checks, and migrate values only through the secret boundary. | Integration gate |
| Existing endpoint shapes change during backend refactor. | UI regressions and lost user-entered state. | Medium | Capture API fixtures, use versioned adapters, and run frontend contract tests before switching authority. | API compatibility gate |
| Legacy Python workers and new ADK workers write conflicting state. | Duplicate jobs, sends, or application runs. | High | Add source-runtime markers and idempotency keys, run shadow mode, and restrict one writer per workflow during cutover. | Cutover gate |
| Provider or browser tests are flaky in the local environment. | False confidence or blocked validation. | High | Separate deterministic tests from opt-in live tests, use fixtures/fakes, and record environment prerequisites. | Validation owner |
| Secrets or personal data leak into logs, prompts, screenshots, or docs. | Credential compromise and privacy breach. | Medium | Central redaction, secret-labelled field filters, synthetic fixtures, log scans, and review before publishing artifacts. | Security gate |
| File paths become invalid after moving the project or data root. | Missing resumes, documents, screenshots, or proof. | Medium | Use a file manifest with checksums and relative path mapping, then verify every referenced file before cutover. | Migration owner |
| Rollback cannot restore the exact previous state. | Extended outage or irreversible data loss. | Low/High impact | Snapshot DB and files together, record last legacy run, rehearse restore, and keep the GitHub baseline available. | Release gate |

## 3. Phase exit decision

Phase 1 is complete for discovery and preservation planning. Implementation may proceed to ADK architecture only after the pending fixture, API-capture, and runtime-table inventory items are scheduled as explicit Phase 2 tasks. No production data migration or write cutover is authorized by these documents alone.
