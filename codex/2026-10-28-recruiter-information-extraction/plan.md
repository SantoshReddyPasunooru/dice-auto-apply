# Recruiter Information Extraction Plan

## What this feature gives managers

Administrators will be able to review recruiter details found in each customer's Gmail conversations without copying contact information by hand. Each recruiter record will show the name, email, phone number, company, role, and useful source links when those details are supported by the customer's messages.

The system will keep uncertain details visible for review instead of silently guessing. Records will remain separated by customer, and every saved detail will point back to the message that supports it.

## Numbered task groups

### 1. Identify recruiter details from reviewed messages

**Outcome and value:** A manager can open a recruiter-related conversation and see the contact details the system found.

**Delivery:** Extract recruiter name, email address, phone number, company, role, and relevant links from the Phase 3 message and conversation records. Normalize common variations such as phone formatting and email casing. Keep the original message and thread identifiers as evidence.

**Codex-owned area:** Recruiter extraction models, parsing rules, and profile-scoped service code inside the Phase 4 feature directory.

**Dependencies:** Phase 1 domain contracts, Phase 2 customer authorization, and Phase 3 conversation timeline data.

**Complete when:** A synthetic recruiter message produces the supported fields with source references and no data from another customer.

### 2. Handle missing, conflicting, and uncertain details

**Outcome and value:** Managers can trust that a recruiter record does not present an unsupported guess as fact.

**Delivery:** Store a field only when its value has evidence and a confidence score. Keep multiple supported values when sources conflict, mark the conflict for review, and leave unsupported fields empty. Explain why a value was accepted or flagged.

**Codex-owned area:** Evidence and confidence rules inside the Phase 4 directory.

**Dependencies:** The normalized message metadata and explainable classification produced by Phase 3.

**Complete when:** Ambiguous names, multiple phone numbers, conflicting companies, and missing fields are represented safely and understandably.

### 3. Deduplicate recruiters within one customer profile

**Outcome and value:** A manager sees one useful recruiter record when the same recruiter appears across several conversations.

**Delivery:** Match records conservatively using normalized email first, then supported combinations of name, company, and phone. Merge evidence and preserve every source reference. Do not merge records merely because they share a company or job title.

**Codex-owned area:** Profile-scoped recruiter store and deduplication service inside the Phase 4 directory.

**Dependencies:** Task groups 1 and 2, stable customer profile identifiers, and Phase 3 message IDs.

**Complete when:** Reprocessing the same messages does not create duplicates, while two different recruiters remain separate.

### 4. Prove offline behavior and optional live-mailbox behavior

**Outcome and value:** Managers can approve extraction with repeatable evidence and a controlled real-mail check.

**Delivery:** Add synthetic fixtures for common recruiter signatures, quoted replies, HTML/plain text, conflicting details, repeated messages, and two customers. Add an opt-in live test that uses a dedicated test mailbox and never runs by default.

**Codex-owned area:** Phase 4 tests, fixtures, live-test guard, and review notes inside this feature directory.

**Dependencies:** Task groups 1–3 and a dedicated test account only when the live test is explicitly enabled.

**Complete when:** Offline tests pass, the opt-in live test proves source-backed output without exposing mailbox content in logs, and profile-isolation checks pass.

## Deliberately outside this phase

Reply drafting, sending, automated recruiter outreach, a global recruiter database, dashboard integration, and changes to another agent's code are excluded. The extracted records are review data for the customer's Gmail profile.
