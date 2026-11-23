# Recruiter Information Extraction Requirements

## Selected scope and user outcome

This is Phase 4 of codex/roadmap.md. The service extracts recruiter name, email, phone, company, role, and relevant source links from each customer's reviewed Gmail messages. It normalizes and deduplicates those records within that customer's profile and preserves evidence and confidence for every accepted field.

The output helps an administrator review recruiter information alongside the customer’s conversation history. It does not send mail, modify Gmail, or create a global recruiter directory.

## Recorded decisions

- Scope, 1A: Include all roadmap fields: name, email, phone, company, role, and relevant links.
- Extraction policy, 2A: Use conservative, evidence-backed rules. Unsupported values stay empty, and conflicts remain visible for review.
- Validation, 3B: Require offline two-customer fixtures and an opt-in live test mailbox. The live test must be explicitly enabled, use a dedicated non-production account, and never run in the default test command.
- Branch: codex/recruiter-information-extraction.
- Feature directory: codex/2026-10-28-recruiter-information-extraction/.

## Profile and account isolation

- Every extraction, lookup, merge, and delete operation requires a customer profile identifier.
- Recruiter records are keyed by profile ID and recruiter ID. A Gmail message ID or email address is not a global key.
- A recruiter with the same email address in two customer profiles produces two profile-scoped records unless a separately approved cross-profile feature exists.
- Source messages, recruiter fields, confidence values, conflicts, and links must never be returned across customer boundaries.
- The live test mailbox must be dedicated to this phase and cannot use an ordinary customer's mailbox.

## Extraction fields

Each field may contain:

- normalized value;
- confidence between 0 and 1;
- source message ID and Gmail thread ID;
- source header or content location;
- extraction rule version;
- review state: accepted, uncertain, or conflict.

Supported fields are recruiter name, email, phone, company, role, and relevant source links such as a company careers page, recruiter profile, scheduling page, or role posting. Links must be validated as URLs and classified by safe link type where possible. Arbitrary message text must not be treated as a link.

## Evidence and conservative decisions

- Email addresses from trusted message headers are stronger evidence than addresses found only in body text.
- A name must be supported by a sender display name, signature, or clear body attribution. Do not use a customer’s name as the recruiter name.
- Phone numbers must be normalized without inventing country codes. Preserve the source form for review if normalization is uncertain.
- Company and role values require nearby text, sender domain context, signature evidence, or a linked job source. A company domain alone is not enough to assert a recruiter’s employer when the evidence conflicts.
- A field is not accepted solely because a keyword or subject contains it.
- Conflicting values remain attached to their individual evidence. The system may choose a primary value only when the rule and confidence threshold are explicit; otherwise the field remains conflict.
- Extraction must be deterministic for the same normalized message, parser version, and rule configuration.

## Normalization and deduplication

- Lowercase and normalize emails before matching; retain display casing separately when useful.
- Normalize phone punctuation and whitespace while preserving country information only when it is explicitly supported.
- Normalize company names and domains for comparison but preserve the evidence-backed display value.
- Match by exact normalized email first. If no email exists, use a conservative composite of normalized name, company, and phone. Name-only or company-only matches must not merge recruiters.
- Reprocessing the same message is idempotent. New evidence updates the existing profile-scoped record without duplicating source references.
- A changed extraction rule creates a new derived result version while preserving the original message and source identifiers.

## Privacy, retention, and logs

- Recruiter contact details and conversation content are sensitive customer data.
- Do not commit real mailbox fixtures, real phone numbers, OAuth tokens, authorization codes, or client secrets.
- Normal logs may include profile ID, recruiter record ID, source message ID, rule version, counts, and safe error categories. They must not include message bodies, full signatures, tokens, or unredacted recruiter contact details.
- Source snippets, if needed for a review screen, must follow the Phase 3 retention and expiry policy. Attachments are out of scope.
- Provide profile-scoped deletion for derived recruiter records without deleting the underlying Gmail message.

## Live test requirements

- The live test is opt-in through an explicit environment flag such as CODEX_LIVE_GMAIL_TEST=1.
- It must require a dedicated test profile ID and expected Gmail address, refuse ordinary customer profiles, and fail if the account identity does not match.
- It may verify extraction against a small set of intentionally prepared test messages, but must assert only structured fields and source IDs.
- It must redact message bodies and contact details from test output and must not send, draft, archive, label, or delete mail.
- The default test command must skip the live test and require no network or Gmail credentials.

## Dependencies and boundaries

- codex/mission.md supplies ownership, privacy, human-control, and customer-isolation rules.
- codex/tech-stack.md supplies Python 3.10+, typed models, profile-scoped persistence, Gmail adapter boundaries, SQLite as the default local option, and fake-provider testing.
- Phase 1 provides Recruiter, RecruiterEvidence, GmailMessage, and error categories.
- Phase 2 provides authorized customer profile and credential boundaries.
- Phase 3 provides normalized messages, conversation grouping, source IDs, and the live dashboard bridge. Phase 4 consumes those interfaces and must not alter Phase 3 files while preparing its own implementation.

## Non-goals

- Reply drafts, approvals, controlled sending, or outbound recruiter communication.
- A shared recruiter database across customers.
- Automatic employment decisions, candidate ranking, or job application actions.
- Attachment OCR or extraction from resume files.
- Production retention policy approval or deletion of source Gmail messages.
- Changes to specs/, docs/superpowers/, unrelated application code, or existing agent-owned specifications.
