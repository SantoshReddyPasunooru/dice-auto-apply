# Inbox Review and Conversation Timeline Plan

## What this feature gives managers

Administrators will be able to review each customer's Gmail activity as a time-ordered conversation and see a clear reason why a message was marked as recruiter contact, interview, right-to-represent request, offer, automated mail, or irrelevant. The review stays inside the customer's own account. This phase prepares the isolated Gmail service and its review data; connecting it to the existing dashboard is a separate integration decision.

## Numbered task groups

### 1. Make each customer's inbox safe to review

**Outcome and value:** An administrator can ask for one customer's mail without opening or changing another customer's mailbox. This is the foundation for trustworthy review.

**Delivery:** Add a read-only inbox update path that checks the customer's connected account, reads new Gmail changes, and records where the next update should resume. Initial setup reads a bounded starting window. A Gmail change marker is a bookmark for later updates.

**Codex-owned area:** Phase 3 mailbox reader and update coordinator under `codex/2026-10-28-inbox-review-conversation-timeline/`; existing Phase 1 and Phase 2 contracts are dependencies, not edit targets.

**Dependencies:** Authorized Phase 2 profile, correct Gmail account identity, minimum read permission, and a Phase 3 Gmail history reader.

**Complete when:** Two sample customers can be updated independently; paused, revoked, disabled, or mismatched accounts cannot be read.

### 2. Show a dependable conversation history

**Outcome and value:** An administrator can follow who said what and when, even when an update is retried after an interruption.

**Delivery:** Save only the information needed for review, group messages by their Gmail conversation identifier, and show them in chronological order. Keep the Gmail message identifier so the same email is never added twice. Mark removed or inaccessible messages accurately rather than silently showing stale content.

**Codex-owned area:** Phase 3 message store, conversation builder, and read-only timeline interface inside this feature directory.

**Dependencies:** Task group 1 and a customer-specific storage location.

**Complete when:** Repeating the same sample update produces the same message count and timeline order, including after a simulated interruption.

### 3. Explain what each message is about

**Outcome and value:** An administrator can find important recruiter activity without guessing why the system placed a message in a category.

**Delivery:** Label messages as recruiter, interview, right-to-represent request, offer, automated, or irrelevant. Show a short reason and allow an uncertain or unclassified result when evidence is weak. Preserve the source message reference for review.

**Codex-owned area:** Phase 3 classification rules and review output inside this feature directory.

**Dependencies:** Task group 2 and synthetic examples of each category.

**Complete when:** Each example has a reproducible label and explanation; ambiguous examples remain visibly uncertain.

### 4. Prove safe recovery and account separation

**Outcome and value:** Managers can approve the phase knowing that interruptions and repeated updates do not duplicate records or mix customer data.

**Delivery:** Run offline sample-mailbox checks for two customers, interrupted updates, rate limits, expired access, missing Gmail history, message deletion, classification, and privacy-safe diagnostics. Document the review evidence.

**Codex-owned area:** Phase 3 tests, synthetic fixtures, and validation evidence inside this feature directory.

**Dependencies:** Task groups 1–3.

**Complete when:** All acceptance checks in `validation.md` pass without live Gmail credentials or a network connection.

## Deliberately outside this phase

Recruiter contact extraction, reply drafts, email sending, new dashboard pages, and changes to another agent's code are excluded. Those belong to later phases or a separately approved integration.
