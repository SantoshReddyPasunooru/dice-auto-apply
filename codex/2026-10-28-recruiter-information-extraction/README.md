# Phase 4 implementation

This directory contains the profile-scoped recruiter extraction service. It reads the Phase 3 local inbox database, extracts supported recruiter fields from reviewed message metadata and short excerpts, and stores derived records in a separate profile-owned SQLite database.

The live dashboard uses the GET route /api/gmail-recruiters?email=... to load the selected customer's records and the POST route /api/gmail-recruiters/extract to reprocess that customer's reviewed messages.

The Gmail page runs extraction after an inbox sync and also provides an explicit Extract recruiter details button. Each recruiter card shows the field value, confidence, and source message ID. Conflicts remain visible for review.

Default offline validation:

    python -m pytest -q codex/2026-10-28-recruiter-information-extraction/tests

The optional live mailbox check must be added behind CODEX_LIVE_GMAIL_TEST=1, a dedicated test profile, and a verified account identity. It must remain read-only and must never run as part of the default test command.
