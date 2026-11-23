# Inbox Review and Conversation Timeline Requirements

## Selected scope and user outcome

This is Phase 3 of `codex/roadmap.md`. An administrator can review one customer's chronological Gmail conversations and see an explainable category for each message: recruiter, interview, right-to-represent (RTR), offer, automated, or irrelevant. The phase includes read-only incremental inbox updates, normalized message metadata, a profile-scoped conversation timeline, safe replay, and classification. It does not create a dashboard integration.

## Recorded decisions

- **Scope, 1A:** Deliver the timeline and all six classification categories together. An uncertain or unclassified outcome is permitted when evidence is insufficient.
- **Update approach, 2A:** Use incremental Gmail history and thread/message identifiers, with bounded retries. Avoid a full mailbox scan on every update.
- **Merge evidence, 3A:** Require deterministic offline replay for two synthetic customer accounts, including isolation and privacy checks. Live Gmail checks remain optional and require explicit opt-in.
- **Branch:** `codex/inbox-review-conversation-timeline`.
- **Feature directory:** `codex/2026-10-28-inbox-review-conversation-timeline/`.

## Customer and mailbox boundaries

- Every read, update, store, and timeline request requires an explicit customer profile identifier. No default or shared mailbox is allowed.
- Reuse Phase 2 authorization state, account-identity verification, and credential boundaries. Only an authorized profile with the required read permission may sync.
- Credentials, update bookmarks, messages, conversations, labels, and errors are keyed to the same customer profile. A Gmail message or thread identifier alone is never a globally unique storage key; use `(profile_id, provider_id)`.
- A failed or disabled account may keep previously stored review data according to its retention policy, but it cannot fetch new mail. Review access remains profile-scoped.

## Inbox update behavior

- On first use, read a bounded starting window and record a Gmail history bookmark for that profile. The window and limits must be explicit and configurable; older mail is not silently promised.
- On later runs, fetch changes since the saved bookmark, follow pagination, retrieve affected message/thread details as needed, and preserve Gmail message and thread identifiers.
- Commit normalized message changes and the new bookmark atomically, or leave the old bookmark in place. A failed page, parse error, or storage error must be safe to retry.
- Upsert messages by `(profile_id, Gmail message ID)`. Apply label changes and deletions/tombstones without duplicating timeline entries. Rebuild affected conversations deterministically.
- If Gmail reports that a history bookmark is too old or invalid, mark that profile as needing a bounded rescan. The rescan must reconcile existing records without duplicating them; it must not silently discard history or affect other profiles.
- Apply rate-limit-aware backoff and bounded retries for temporary failures. Authorization failure, wrong account, missing permissions, and invalid data stop the update with a clear, redacted problem reason.

## Message and conversation review

- Store normalized metadata needed for review: owning profile, provider message/thread IDs, sender and recipients, subject, timestamp, direction, labels, and safe content reference or minimized excerpt where justified.
- A conversation groups messages under the Gmail thread ID for one profile. The timeline orders messages by provider timestamp with a stable provider-ID tie-breaker. Direction distinguishes incoming from outgoing activity.
- The read-only review interface returns customer-specific conversation summaries and ordered message entries. It exposes update status and last successful update time so reviewers know whether a timeline is current.
- Preserve raw provider identifiers for replay and later phases. No message body or attachment is committed to the repository or ordinary logs.

## Explainable classification

- Classify each message into one of the six selected categories, or `uncertain` when evidence is inadequate or conflicting.
- Record a short human-readable reason and the supporting message/header reference for each label. Do not claim certainty from a keyword alone when context is ambiguous.
- Classification must be deterministic for the same normalized input and rule version. Reclassification may update a derived label without duplicating the underlying message.
- Classification is a review aid. It does not send, draft, archive, delete, or modify Gmail messages.

## Privacy and retention

- Minimize stored message content and exclude attachment bytes from this phase. If a body excerpt is needed for classification, keep it only behind profile-scoped access controls and a defined retention boundary; normal logs contain only safe IDs, counts, and error categories.
- Synthetic fixtures must use invented people, domains, and mail content. No real customer mail, OAuth tokens, authorization codes, or client secrets may be checked in.
- Timeline and diagnostic outputs must never include another customer's messages, credentials, bookmark, or classification results.
- Define a clear deletion or expiry path for any locally retained excerpt before production use; exact production retention policy requires a separate approval.

## Dependencies and implementation boundary

- `codex/mission.md` supplies the isolated ownership, human-control, least-privilege, and privacy rules.
- `codex/tech-stack.md` sets Python 3.10+, Gmail OAuth, profile-scoped persistence, typed boundaries, retryable workers, and offline fake-provider testing. SQLite is the default local storage option, behind an interface.
- Phase 1 supplies `GmailMessage`, `Conversation`, error categories, and an initial provider/adapter. That provider currently lists messages but does not expose history pagination or thread retrieval; Phase 3 must add its own compatible read-only provider boundary inside this feature directory rather than edit the earlier phase or unrelated application code.
- Phase 2 supplies customer Gmail lifecycle and credential contracts. This phase consumes them without changing their files.

## Non-goals

- Recruiter contact extraction or deduplication; that is Phase 4.
- Reply drafting, approval, or sending; that is Phase 5.
- Customer review queues, retention/export/deletion workflows, or production dashboard integration; those require later phases or a separate integration contract.
- Live Gmail credentials or network calls in default tests.
- Changes to `specs/`, `docs/superpowers/`, existing dashboard code, or any files outside this Phase 3 feature directory while preparing this specification.
