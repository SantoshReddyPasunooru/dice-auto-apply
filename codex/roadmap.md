# Codex Gmail Operations Roadmap

Implementation proceeds in small, independently reviewable phases. Each phase stays inside `codex/` until an explicit integration contract is approved.

## Codex-Only Workflow

- This file, `codex/roadmap.md`, is the sole roadmap for Codex work.
- Before starting a phase, Codex reads and follows this file; it does not consult `specs/roadmap.md` to choose work.
- Each phase that needs a detailed feature spec gets a directory at `codex/YYYY-MM-DD-feature-name/` containing `plan.md`, `requirements.md`, and `validation.md`.
- Codex never creates feature specifications under `specs/` or `docs/superpowers/`.
- These rules apply to future Codex sessions and take precedence over similarly named project-agent conventions unless the user explicitly changes them.

## Starting the Next Phase

Follow `codex/prompt_spec.md` for the complete questionnaire and spec-writing contract.

Use this sequence whenever a new Codex phase is requested:

1. Find the next unfinished phase in this file.
2. Prepare the branch name `codex/feature-name`; do not create it until the feature questions are answered.
3. Ask one grouped user questionnaire with exactly three multiple-choice questions:
   - Scope: desired user outcome and in-scope behavior.
   - Decisions: constraints, dependencies, non-goals, and open choices.
   - Validation: success criteria, safety checks, and merge readiness.
   Each question must offer 2–3 mutually exclusive choices, put the best default first, and mark it `(Recommended)`. Include a short description of the tradeoff for every choice. Do not ask open-ended questions when a reasonable choice set can be provided.
4. Create `codex/YYYY-MM-DD-feature-name/` containing:
   - `plan.md` with numbered task groups.
   - `requirements.md` with scope, decisions, and context.
   - `validation.md` with implementation checks and merge criteria.
5. Stop after the feature spec unless the user explicitly asks to implement it.

## Phase 1 — Constitution and Domain Contracts

- Define profile-scoped interfaces for mailbox access, message storage, conversation state, recruiter extraction, drafting, sending, and audit events.
- Define validation rules, idempotency keys, error categories, and privacy/redaction rules.
- Add contract tests using fake Gmail responses and synthetic, non-personal fixtures.

Done when the domain contracts can be tested without Gmail credentials or network access.

## Phase 2 — Customer Gmail Profiles

- Create profile registration and lifecycle states: pending, authorized, paused, revoked, and disabled.
- Implement per-profile OAuth setup, token handling, scope checks, and account-identity verification.
- Add profile-scoped configuration and health diagnostics without exposing secrets.

Done when two synthetic profiles can authenticate and operate independently in tests.

## Phase 3 — Inbox Review and Conversation Timeline

- Poll or sync Gmail messages using provider history/thread identifiers.
- Store normalized metadata and build a chronological conversation timeline.
- Classify recruiter, interview, RTR, offer, automated, and irrelevant messages with explainable outcomes.
- Support safe replay after interruption without duplicate records.

Done when a fixture mailbox can be synchronized repeatedly and produce the same profile-scoped timeline.

## Phase 4 — Recruiter Information Extraction

- Extract recruiter name, email, phone, company, role, and relevant source links.
- Normalize and deduplicate records within the customer profile.
- Preserve evidence links and confidence for every extracted field.

Done when extraction results are reproducible, source-backed, and never cross profile boundaries.

## Phase 5 — Reply Drafting and Controlled Sending

- Generate reply drafts from the current thread and customer-approved context.
- Validate recipient, sender identity, thread ID, attachments, and duplicate-send conditions.
- Require an explicit approval path before sending by default.
- Record the complete draft and send-attempt audit trail without leaking sensitive content into ordinary logs.

Done when a test send is idempotent, correctly threaded, attributable to one profile, and safely recoverable after failure.

## Phase 6 — Review Operations and Integration Gate

- Add customer-facing review queues for unread mail, drafts, recruiter records, failures, and pending approvals.
- Add retention, export, deletion, and access-review workflows.
- Only after review, define a narrow adapter contract for any required integration with the existing application.

Done when the Gmail subproject can run and be reviewed as an isolated unit, and any integration has an explicit owner, interface, tests, and rollback plan.

## Change Control

Every phase must preserve the isolation rules in `mission.md`. A request that requires modifying `specs/`, `docs/superpowers/`, or existing application code is a separate integration task and must be approved explicitly before implementation.
