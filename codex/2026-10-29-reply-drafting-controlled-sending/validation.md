# Phase 5 Validation: Reply Drafting and Controlled Sending

## Manager-facing acceptance checks

### Draft creation

- A manager can choose one conversation and request a reply draft.
- The draft clearly shows the customer account that will send the reply.
- The draft clearly shows the recipient, subject, body, and source conversation.
- The draft uses only the selected conversation and approved customer context.
- A draft is never created for an account different from the selected profile.

### Review and approval

- A manager can edit a draft before approval.
- The dashboard clearly shows that an edited draft has not been sent.
- The send action requires a separate explicit approval immediately before sending.
- Approval for one draft does not approve another draft or a later follow-up.
- Attachments are absent unless a future approved requirement adds them.

### Safe sending

- A reply is sent only from the selected customer’s authorized Gmail account.
- The reply remains attached to the original Gmail conversation.
- Invalid, ambiguous, missing, or mismatched recipient and thread information stops the send before Gmail is contacted.
- A repeated submission with the same idempotency key does not send a duplicate reply.

### Audit and recovery

- The system records draft creation, edits, approval, send attempt, result, and failure outcome.
- The audit record identifies the customer profile, conversation, operator, and timestamps.
- A failed or interrupted send is not displayed as successful.
- A retry is allowed only when the previous attempt is known to be safe to retry.
- One customer’s failure does not affect another customer’s drafts or send attempts.

## Technical evidence

### Unit and contract tests

- Test draft creation from synthetic messages and confirm the source thread is retained.
- Test recipient extraction and normalization for valid, malformed, missing, and multiple addresses.
- Test sender identity validation against the selected customer profile.
- Test rejection of missing or mismatched thread identifiers.
- Test approval state transitions and rejection of send attempts without fresh approval.
- Test idempotency for repeated send requests and repeated worker retries.
- Test attachment policy rejects attachments in this phase.
- Test safe classification of provider failures, authorization failures, rate limits, and duplicate-send responses.

### Profile-isolation tests

- Create two synthetic customer profiles with separate conversations and tokens.
- Confirm a draft for profile A cannot read profile B’s conversation.
- Confirm a send request for profile A cannot use profile B’s sender identity or token.
- Confirm audit events and idempotency keys remain separate for both profiles.
- Confirm a failure in profile A leaves profile B’s draft and send state unchanged.

### Privacy checks

- Confirm ordinary logs contain no full message bodies, draft bodies, tokens, OAuth secrets, or attachment contents.
- Confirm test fixtures contain only synthetic customer and recruiter data.
- Confirm draft and audit reads require the correct profile context and operator authorization.

### Failure and retry checks

- Simulate Gmail authorization expiry and confirm the send stops with a reconnect-required state.
- Simulate a transient provider failure and confirm bounded retry with backoff.
- Simulate an unknown provider response and confirm the system does not blindly retry or report success.
- Simulate a timeout after Gmail may have accepted the message and confirm the idempotency record prevents an unsafe duplicate.
- Simulate a process restart between approval and send and confirm the state is recoverable without silently sending.

### Offline-test expectations

- Default unit, contract, isolation, and failure tests must run without Gmail credentials or network access.
- Gmail API calls must be behind an injectable adapter or fake provider.
- Live Gmail validation, if later required, must be explicitly opt-in and use a dedicated test account.

## Merge readiness

The phase is ready for review only when:

1. All manager-facing acceptance checks pass.
2. Unit, contract, profile-isolation, privacy, retry, and duplicate-send tests pass.
3. No test requires personal Gmail credentials or network access by default.
4. The implementation demonstrates explicit approval immediately before every send.
5. The implementation demonstrates correct profile and thread identity at the send boundary.
6. Audit records are present for both successful and failed attempts.
7. The change remains inside the Codex-owned boundary or uses an explicitly approved adapter contract.
