# Codex Gmail Operations Technology Stack

## Boundary

This document describes the technology constraints for the isolated Gmail subproject. It is a planning contract, not permission to modify the repository's existing implementation outside `codex/`.

## Development Process

Implementation work may proceed autonomously inside the project workspace after the user explicitly requests it. Local file inspection and edits, ordinary dependency installation, tests, local process management, and debugging are in scope. Deployment, publishing, production-data changes, unrelated-directory access, production credentials, external messages, and destructive changes require explicit approval. Prefer workspace-local alternatives before requesting broader permissions.

All implementation work is delivered in reviewable milestones. Each milestone ends with a report of changes, tests, risks or incomplete work, review files/diff, and the next proposed milestone. When the user requests implementation, the live local dashboard is the integration target where applicable; this does not relax Codex ownership or account-isolation boundaries.

## Codex Specification Location

`codex/roadmap.md` is the only roadmap Codex follows. New Codex feature specifications belong under `codex/YYYY-MM-DD-feature-name/` and contain `plan.md`, `requirements.md`, and `validation.md`. The existing `specs/` and `docs/superpowers/` trees are outside Codex ownership and must remain untouched.

## Core Components

- Language: Python 3.10+ for Gmail adapters, message processing, and profile-scoped workers.
- Gmail access: Google Gmail API through OAuth 2.0 with per-profile credentials and refresh tokens.
- Authentication storage: local machine-only token files or an approved secret store; never commit credentials, tokens, message bodies, or OAuth client secrets.
- Persistence: a profile-scoped store for message metadata, thread state, recruiter records, drafts, send attempts, and audit events. SQLite is the default local choice; the storage interface must allow a later managed database without changing domain logic.
- Message parsing: standard-library email parsing plus explicit MIME/HTML handling; preserve the original Gmail message and thread IDs.
- Validation: typed domain models and schema validation at API and persistence boundaries.
- Background work: bounded, retryable workers with per-profile queues and rate-limit-aware backoff.
- Testing: unit tests with Gmail API fakes, fixture-based parsing tests, authorization tests, duplicate-send tests, and profile-isolation tests. Live Gmail tests require explicit opt-in and a dedicated test account.

## Domain Model

The minimum stable entities are:

- `CustomerProfile`: customer identity, Gmail address, authorization state, labels, and policy settings.
- `GmailMessage`: immutable provider IDs, headers, timestamps, sender/recipient addresses, labels, and normalized content references.
- `Conversation`: Gmail thread identity, participants, status, latest activity, and linked customer profile.
- `Recruiter`: normalized person and organization details with source message references and confidence.
- `ReplyDraft`: proposed content, source thread, intended sender, recipient validation, approval state, and expiration.
- `SendAttempt`: idempotency key, provider result, timestamp, and failure classification.
- `AuditEvent`: actor, action, profile, object reference, timestamp, and outcome.

## Required Design Constraints

- Every repository/service method requires a customer profile context; no unscoped mailbox queries.
- Provider IDs and idempotency keys are used to make polling and sending safe to retry.
- Read, classify, draft, and send are separate operations with separate authorization checks.
- Raw message content is minimized, encrypted or access-controlled where stored, and redacted from normal logs.
- Recruiter extraction is evidence-backed: each normalized field points to the source message or header from which it came.
- External Gmail calls are isolated behind adapters so tests do not require network access.
- Changes must be additive within `codex/` until an explicit integration task defines the contract and review boundary.

## Security and Privacy

Treat customer email, recruiter contact details, resumes, and conversation content as sensitive. Do not print them in logs, commit them to fixtures, include them in prompts without a documented need, or expose one customer's data to another customer's worker. Any retention, deletion, export, or redaction behavior must be defined before production use.
