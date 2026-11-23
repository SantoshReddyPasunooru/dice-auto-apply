# Inbox Review and Conversation Timeline Validation

## Observable acceptance checks

1. A reviewer selects customer A and sees only A's Gmail conversations, ordered from earlier to later activity. Selecting customer B shows only B's conversations, even when Gmail returns the same message or thread ID for both sample accounts.
2. Running the same mailbox update twice leaves the same number of messages, the same conversation order, and the same labels. A retry after interruption has the same result.
3. New mail, a changed label, and a deleted message appear correctly after an incremental update. The reviewer can see when the account was last updated and whether an update failed.
4. Recruiter, interview, right-to-represent, offer, automated, and irrelevant sample messages each receive a reproducible label and a short explanation. Ambiguous mail is shown as uncertain rather than guessed.
5. A paused, revoked, disabled, wrong-account, or insufficient-permission profile cannot fetch mail. An issue with customer A does not stop customer B's update.
6. Normal diagnostics reveal no tokens, full message bodies, attachment bytes, or another customer's information.
7. All required checks run offline using synthetic accounts and fake Gmail responses; a live Gmail account is optional.

## Technical test evidence

- **Provider contract:** Fake paginated Gmail history and message/thread retrieval verify an initial bounded sync, incremental changes, page traversal, changed labels, deletions, and stable Gmail identifiers.
- **Checkpoint and replay:** Inject a failure after one history page and before storage commit. Verify that the bookmark does not advance, the next run replays safely, and `(profile_id, message_id)` remains unique. Repeat with a failure immediately after commit to prove the retry is still idempotent.
- **Expired history:** Simulate an invalid/expired history bookmark. Verify a bounded rebaseline reconciles messages and tombstones without duplicate records or cross-profile changes.
- **Timeline:** Verify per-profile thread grouping, timestamp ordering with a deterministic tie-breaker, incoming/outgoing direction, and update status.
- **Classification:** Use invented examples for all six labels, ambiguous wording, quoted text, and conflicting signals. Assert stable category, reason, source reference, and rule version on replay.
- **Authorization and isolation:** Verify every read path requires a profile ID and that only an authorized, identity-matched, read-scoped profile can call the provider. Use colliding Gmail IDs across two fake accounts and assert that storage and review responses stay separate.
- **Privacy:** Inspect logs, diagnostics, error paths, and test fixtures for secrets, full bodies, and real contact data. Confirm any retained excerpt is profile-scoped and subject to its documented expiry/deletion path.

## Failure and retry behavior

- Rate limits and temporary provider failures use capped backoff, preserve the old bookmark, and allow a later retry without duplicate records.
- Invalid credentials, revoked access, wrong account, and missing permissions stop immediately with a safe reason and no repeated provider calls.
- Malformed messages are quarantined or reported for review without advancing past uncommitted changes or corrupting other messages.
- One profile's failure never advances another profile's bookmark or changes its timeline.
- All default validation uses fake provider responses and synthetic mail; it makes no network request and requires no OAuth credential.

## Merge readiness

The branch is ready for merge only when the seven manager-facing checks pass; offline provider, replay, classification, isolation, and privacy tests pass; the update bookmark and data commit are safe to retry; all new implementation and evidence remain under `codex/2026-10-28-inbox-review-conversation-timeline/`; and the reviewer confirms that no existing application or other agent-owned files changed as part of this phase. Live Gmail testing may supplement the evidence but is not required by choice 3A. Production dashboard integration and production retention approval remain separate work.
