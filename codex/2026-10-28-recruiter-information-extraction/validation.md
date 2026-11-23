# Recruiter Information Extraction Validation

## Observable acceptance checks

1. A recruiter message produces a reviewable record containing supported name, email, phone, company, role, and source links when those details are present.
2. Every accepted field shows where it came from, how confident the extraction is, and whether it needs review.
3. Missing or conflicting details stay empty or visibly flagged. The system does not silently choose unsupported values.
4. Reprocessing the same customer messages keeps one recruiter record and accumulates source evidence without duplicates.
5. Two customers with similar or identical recruiter details remain isolated. A reviewer of customer A cannot see recruiter records or source references for customer B.
6. A recruiter’s details are normalized consistently, while the original evidence remains available through its message and thread identifiers.
7. The default test command uses only synthetic fixtures, no network, no Gmail credentials, and no real contact details.
8. An explicitly enabled live test can read only the dedicated test mailbox, verifies the account identity, and does not modify Gmail.

## Technical test evidence

- Field extraction: Test sender headers, display names, signatures, body text, plain text, HTML-derived text, role links, scheduling links, company links, phone formats, and missing fields.
- Evidence: Assert every accepted field has the correct profile ID, source message ID, thread ID, source location, confidence, and rule version. Assert unsupported fields have no fabricated evidence.
- Conflicts: Use two messages with different recruiter names, phones, companies, roles, or links. Verify each candidate value retains separate evidence and the result is conflict or uncertain unless the documented threshold resolves it.
- Normalization: Verify email casing, phone punctuation, URL normalization, company spacing, and common display-name formatting produce stable comparisons.
- Deduplication: Reprocess one message repeatedly and merge several messages from the same recruiter. Verify one profile-scoped recruiter record and unique source references. Verify same email under two customer profiles creates two records.
- Quoted and automated content: Ensure an old quoted signature does not override the current sender without evidence. Ensure automated messages and unrelated messages do not create recruiter records.
- Isolation: Use colliding Gmail message IDs, recruiter emails, and company names in two fake profiles. Assert every read, write, merge, and deletion operation requires and honors the profile context.
- Privacy: Inspect fixtures, logs, diagnostics, and error messages for tokens, real contact details, full message bodies, and unredacted signatures. Verify derived-record deletion leaves the source Gmail message untouched.
- Live test guard: Run the live test without the opt-in flag and verify it is skipped. Run it with the flag and a dedicated test profile, verify identity checks and structured redacted output, then verify no Gmail mutation calls occur.

## Failure and retry behavior

- A malformed message produces a safe extraction error tied to its profile and source message ID; it does not block other messages or profiles.
- A temporary provider or storage failure can be retried without duplicate recruiter records or source evidence.
- An account mismatch, revoked authorization, missing permission, or non-dedicated live test profile stops before extraction and before any mailbox mutation.
- A failed merge leaves the prior recruiter record and evidence unchanged.
- A link, phone, or email that fails validation remains unaccepted and is available as an uncertainty reason without being logged in full.

## Merge readiness

The branch can be merged only when all manager-facing acceptance checks pass, the offline extraction and isolation tests pass, the default test command remains credential-free, the opt-in live mailbox test is guarded and read-only, retries are idempotent, and no file outside the Phase 4 feature directory was changed while preparing this feature specification. Live dashboard integration will be included when this phase is implemented, using a narrow adapter and the existing profile tabs.
