# Phase 3 implementation

This directory contains a read-only, profile-scoped Gmail inbox service. The live dashboard now calls it through a narrow backend bridge; the Gmail processing code remains in this Codex-owned directory.

## Components

- `gmail_inbox/provider.py`: a Gmail API discovery-client adapter for profile checks, bounded initial listing, history pages, and message metadata. Pass a separately authorized Google service for the selected customer. The adapter never creates OAuth credentials.
- `gmail_inbox/service.py`: checks Phase 2 profile state, read permission, and the authenticated address; then syncs messages and produces an authorized conversation review result.
- `gmail_inbox/store.py`: SQLite message and cursor storage keyed by customer profile. Message changes and cursor advance in one transaction. Use a database path **outside the repository** for real data; new database files are created with user-only permissions.
- `gmail_inbox/classify.py`: deterministic, explainable review categories. Unclear or conflicting mail is marked `uncertain`.

## Wiring contract

Construct `InboxService(profile_manager, provider_for, store)`. `profile_manager` is the Phase 2 manager with `get(profile_id)`. `provider_for(profile_id)` must return a `GoogleGmailReader` wrapping a Gmail discovery client authorized for exactly that profile. It must not return a shared global client. Call `sync(profile_id)` to update one mailbox. Call `review(profile_id, allowed_profile_ids=...)` only after the calling application has determined which customer profiles the reviewer may access; the service enforces membership in that explicit set.

The initial scan is bounded to 100 messages by default, using pages of at most 50. Incremental history is capped at 20 pages per run; changing these limits requires an explicit service configuration. A Gmail history expiry triggers a bounded rescan and a check of up to 100 previously stored messages for confirmed deletions. The resulting `history_gap` flag stays visible because older events may not be reconstructable.

The service stores subject, addresses, labels, category, reason, and a Gmail metadata snippet of up to 240 characters. Snippets expire after seven days by default and are removed on read or sync; they are not reintroduced by replay after expiry. A profile can be deleted from the local store with `delete_profile(profile_id)`. Production retention rules and dashboard integration require separate review.

## Offline validation

Run from the repository root with a Python environment that has `pytest`:

```sh
python -m pytest -q codex/2026-10-28-inbox-review-conversation-timeline/tests
```

The tests use invented mail and fake providers. They require no Gmail credentials or network connection.

## Live dashboard integration

The backend route `GET /api/gmail-inbox?email=...` reads the selected customer's saved timeline. `POST /api/gmail-inbox/sync` updates it using that customer's existing OAuth token. Both routes resolve the customer through the dashboard's existing access check. The bridge lives in `backend/src/services/gmailInboxService.js` and calls `gmail_inbox.cli` as a separate Python process. The Gmail page shows a **Sync inbox** action, update status, and expandable conversations for the active customer tab.

The database is stored under that customer's ignored `data/user-data/<profile-id>/` directory. OAuth tokens remain in the existing per-customer home directory; they are passed to the Python process by file path, never in an API response. A first sync reads at most 100 recent messages. Sending, drafting, and recruiter contact extraction remain later phases.
