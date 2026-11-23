# Constitution and Domain Contracts Requirements

## Selected Scope

This feature defines the Gmail operations contracts, adds the first Gmail API adapter, and creates offline contract tests. It intentionally defers permanent storage implementation.

## User Outcome

Future Gmail features can be built on one consistent, profile-scoped foundation. A customer mailbox can be addressed, read, classified, drafted against, or sent from only when the customer profile is explicit and verified.

## Decisions

- **Scope choice:** Include the contracts, offline tests, and initial Gmail API implementation.
- **Storage choice:** Defer SQLite and managed persistence. The contracts must not depend on a specific storage engine.
- **Validation choice:** Require profile isolation, idempotency, privacy redaction, and offline tests before this phase is complete.
- **Branch:** `codex/constitution-domain-contracts`.
- **Spec directory:** `codex/2026-10-28-constitution-domain-contracts/`.

## Required Domain Contracts

The phase must define profile-scoped contracts for:

- Mailbox access and Gmail provider communication.
- Message metadata and content references.
- Conversation and thread state.
- Recruiter information extraction results and source evidence.
- Reply drafts and approval state.
- Send attempts and provider outcomes.
- Audit events and privacy-safe operational records.

Each contract must make the owning customer profile explicit. No operation may silently default to a global mailbox or shared customer context.

## Gmail Adapter Requirements

- Keep Gmail API-specific calls behind one adapter boundary.
- Verify that the authenticated Gmail address matches the requested customer profile.
- Request only the Gmail permissions needed by the operation.
- Preserve Gmail message and thread identifiers for safe replay and future linking.
- Classify authorization, account mismatch, rate-limit, transient provider, permanent provider, and validation failures.
- Never place OAuth tokens, client secrets, full message bodies, or customer-sensitive content in normal logs.
- Do not send real customer email as part of automated tests or default development behavior.

## Idempotency and Retry Requirements

- Use stable provider identifiers for read and synchronization operations.
- Require an idempotency key for operations that could create a draft, send attempt, or audit event more than once.
- Retry only failures classified as temporary or rate-limit related.
- Do not retry wrong-account, invalid-recipient, revoked-authorization, or other permanent failures without a new decision.
- Repeating the same fake provider response must produce the same domain result without duplicate side effects.

## Privacy and Isolation Requirements

- Synthetic fixtures must not contain real customer or recruiter information.
- Tests must prove that profile A cannot read, change, or send using profile B's context.
- Logs must use identifiers and redacted summaries rather than message content or secrets.
- Derived recruiter fields must retain a source-message reference without requiring raw message content in normal output.
- All new files for this feature remain inside `codex/2026-10-28-constitution-domain-contracts/`.

## Dependencies

- `codex/mission.md` for ownership and isolation rules.
- `codex/tech-stack.md` for technology and domain constraints.
- Google Gmail API client behavior, represented through a fake provider in offline tests.

## Non-Goals

- Permanent database schema or retention policy implementation.
- Customer onboarding or OAuth user interface.
- Inbox polling, conversation timeline UI, recruiter extraction workflow, reply drafting workflow, or production send approval UI.
- Integration with the existing application outside `codex/`.

## Context for Reviewers

This is a foundation phase. Its success is measured by clear boundaries and trustworthy behavior under fake inputs, not by the number of customer-facing screens delivered. Later phases may build on these contracts without redesigning account ownership, retries, or privacy rules.
