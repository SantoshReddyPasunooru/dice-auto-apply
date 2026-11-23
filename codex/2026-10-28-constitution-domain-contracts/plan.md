# Constitution and Domain Contracts Plan

## Feature Purpose

This phase creates the shared foundation for the Gmail operations subproject. It gives future work a clear way to read mail, understand conversations, identify recruiters, prepare replies, send messages, and record what happened.

The goal is to make the Gmail work safe to extend without mixing one customer's account with another customer's account. This phase includes the first Gmail API connection layer, but it does not build permanent application storage yet.

## What This Phase Solves

Without this foundation, each later feature could invent its own Gmail access rules, customer identity handling, retry behavior, or privacy protections. That would make the system difficult to review and increase the risk of sending or exposing information from the wrong customer account.

## Task Groups

### 1. Define the Gmail operations vocabulary

**Manager outcome:** Everyone uses the same meaning for a customer profile, message, conversation, recruiter, reply draft, send attempt, and audit event.

**What will be delivered:** A small set of clearly documented contracts describing the information each Gmail operation needs and returns. Each operation will require a customer profile so account context cannot be accidentally omitted.

**Technical boundary:** The contracts are interfaces and typed data models. They describe behavior without committing the project to a permanent database.

**Depends on:** `codex/mission.md` and `codex/tech-stack.md`.

**Complete when:** A reviewer can trace every planned Gmail action to a named contract and see which customer profile owns the action.

### 2. Add the first Gmail API connection layer

**Manager outcome:** The Gmail subproject has one controlled entry point for connecting to Gmail and requesting mailbox information.

**What will be delivered:** An adapter around the Gmail API that handles profile context, requested permissions, account-identity checks, and provider errors. The adapter will support the read and message operations needed by the contracts, while keeping provider-specific details out of the rest of the domain.

**Technical boundary:** This is the initial Gmail API implementation selected for this phase. It does not create shared customer storage, send real customer messages by default, or move existing application code into `codex/`.

**Depends on:** Task Group 1 and test doubles for Gmail responses.

**Complete when:** The adapter can be exercised with fake Gmail responses and can clearly report authorization, identity, rate-limit, and provider failures.

### 3. Establish safe repeat and failure rules

**Manager outcome:** If a Gmail operation is interrupted and run again, it does not quietly create duplicate work or send the same action twice.

**What will be delivered:** Rules for stable provider identifiers, idempotency keys, retryable versus non-retryable failures, and safe handling of rate limits. Privacy-safe logging rules will identify what can be recorded without exposing message content or secrets.

**Technical boundary:** These rules apply to the contracts and Gmail adapter. They do not implement long-term retention or a database migration.

**Depends on:** Task Groups 1 and 2.

**Complete when:** The behavior for retry, duplicate requests, expired authorization, wrong-account access, and rate limiting is documented and tested.

### 4. Prove the foundation offline

**Manager outcome:** The foundation can be checked without using a real customer mailbox or requiring Gmail credentials.

**What will be delivered:** Contract tests using fake Gmail responses and synthetic, non-personal fixtures. Tests will cover customer-profile isolation, account identity, required permissions, idempotency, privacy redaction, and expected error handling.

**Technical boundary:** Live Gmail tests are not required for this phase. No real customer data may be committed as a test fixture.

**Depends on:** Task Groups 1–3.

**Complete when:** The full Phase 1 test set passes offline and demonstrates all four selected guarantees: profile isolation, idempotency, privacy redaction, and offline testability.

## Deliberately Not Included

- Permanent SQLite or managed-database persistence.
- Customer profile registration and OAuth onboarding screens.
- Inbox synchronization and conversation timeline features.
- Recruiter extraction implementation beyond the contract needed by later work.
- Reply drafting or sending real customer messages.
- Changes to `specs/`, `docs/superpowers/`, or unrelated application code.
