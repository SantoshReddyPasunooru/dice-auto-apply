# Phase 5 Requirements: Reply Drafting and Controlled Sending

## Selected scope

The first version will:

- Create reply drafts from one selected Gmail conversation.
- Use only that conversation and approved context from the selected customer profile.
- Show the intended recipient, sender identity, subject, body, source thread, and approval state.
- Allow a manager to review and edit the draft.
- Require explicit approval immediately before every send.
- Send only after recipient, sender, thread, attachment, and duplicate-send checks pass.
- Record the draft, approval, send attempt, result, and failure outcome.
- Keep replies profile-scoped and attached to the original Gmail thread.

## User outcome

A manager reviewing a customer’s Gmail can prepare a response to a recruiter, verify exactly which customer account will send it, approve it once, and know whether Gmail accepted the message. The manager should never need to guess whether a reply was sent or whether it was attached to the correct conversation.

## Decisions selected

### Scope decision: reviewed drafts with approval before sending

The recommended scope was selected: prepare a draft, allow review, and require approval before sending. Automatic sending is explicitly out of scope for this phase.

### Context and attachment decision

Drafts may use only the selected customer’s current conversation and approved profile information. Attachments are not included by default. The first version must not attach a resume or other file unless a later approved requirement defines attachment selection, validation, and approval.

### Approval and validation decision

Every send requires a new explicit approval immediately before the send attempt. Approval is not reusable for another conversation or a later follow-up. Duplicate-send protection and audit recording are mandatory.

## Constraints

- All operations require a customer profile context.
- A draft must name its source Gmail thread and intended sender.
- The sender must be the authorized Gmail account belonging to the selected customer profile.
- The recipient must be derived from the selected conversation and must pass address validation.
- Ambiguous recipients, missing thread identifiers, missing authorization, missing required scopes, and conflicting sender identity must stop the send.
- Read, draft, approval, and send operations must have separate authorization checks.
- The system must not guess missing recipients, infer approval, or silently switch customer accounts.
- Raw message bodies and draft content must not be written to ordinary logs.
- Provider identifiers and idempotency keys must remain available for safe retry and audit.

## Dependencies

- Phase 2 customer Gmail profiles and durable per-profile authorization.
- Phase 3 profile-scoped messages, threads, and conversation review.
- Existing Gmail OAuth permissions sufficient for the approved send operation.
- Profile-scoped persistence for drafts, approvals, send attempts, and audit events.
- A Gmail provider adapter that can create or send a message within the original thread.

## Non-goals

- Automatic or scheduled sending.
- Approval that applies to multiple conversations.
- Automatic follow-up replies.
- Resume or other file attachments in the first version.
- Sending from a different customer profile.
- Sending to a recipient not present in the selected conversation without a later approved requirement.
- Bulk reply generation or bulk sending.
- Changes to another agent’s specifications or unrelated application code.
- Creating feature files outside codex/.

## Privacy and security rules

- Customer email content, recruiter contact details, and draft replies are sensitive.
- Draft and audit access must be limited to the authorized operator and the selected customer profile.
- Logs should contain identifiers, statuses, timestamps, and safe error categories, not full message bodies or draft text.
- Tokens, OAuth client secrets, credentials, and customer message content must remain outside version control.
- Test fixtures must use synthetic messages and addresses.
- A profile-scoped worker must never read, draft, or send from another profile.

## Account-isolation rules

- Every draft, approval, send attempt, and audit event must include the customer profile identifier.
- The sender account must be checked against the selected profile immediately before sending.
- The original Gmail thread identifier must be stored and validated.
- Idempotency keys must include enough profile and draft identity to prevent cross-profile collisions.
- A failure for one customer must not alter another customer’s drafts, tokens, queues, or send history.

## Context from the Codex constitution

codex/mission.md defines Gmail operations as an isolated Codex-owned subproject for customer profiles, inbox activity, recruiter conversations, replies, and audit events. It requires human control over sending, thread fidelity, least privilege, traceability, and safe failure.

codex/tech-stack.md requires Python 3.10+, Gmail OAuth 2.0, profile-scoped persistence, typed domain models, provider adapters that can be tested without network access, bounded retryable workers, and synthetic fixture tests. SQLite is the default local store, with a storage interface that can later support a managed database.

## Integration boundary

This specification remains inside the Codex Gmail subproject. Any connection to the existing application must be a later, explicitly approved adapter task with an owner, interface, tests, and rollback plan.
