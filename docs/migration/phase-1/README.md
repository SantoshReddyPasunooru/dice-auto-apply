# Phase 1 — Discovery and Preservation

Status: complete as a baseline for the Google ADK migration.

This phase records the current product surface, workflow and API boundaries, data-preservation rules, and migration acceptance criteria before ADK implementation changes the runtime.

Documents:

- [System inventory](system-inventory.md)
- [Workflow and API map](workflow-and-api-map.md)
- [Data preservation and migration rules](data-preservation-and-migration.md)
- [Acceptance criteria and risk register](acceptance-and-risk-register.md)

## Preservation contract

The migration must preserve profile ownership, persisted identifiers, job and application history, resume and document references, Gmail authorization state, browser/session recovery state, approval gates, and the distinction between proposed, verified, paused, failed, and submitted outcomes.

Credential values, OAuth tokens, passwords, message bodies, resumes, screenshots, and customer data remain machine-local or in an approved secret store. They must not be copied into migration documentation, prompts, logs, Asana, or Git.

## Evidence baseline

- Repository snapshot: Git commit `3be59a8` on `backup/pre-google-adk-migration-2026-12-01`.
- Frontend production build passes with `npm run build`.
- The full backend suite was not a clean baseline because browser/provider tests hit environment-dependent failures and the run was stopped after hanging. See the risk register.
