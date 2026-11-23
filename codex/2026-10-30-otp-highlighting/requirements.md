# OTP Highlighting Requirements

## Selected scope

The feature will:

- Detect likely one-time passcodes in incoming customer Gmail messages.
- Highlight detected codes inside the selected customer’s Gmail tab.
- Show the code immediately in plain text.
- Identify the source message and explain why it was detected.
- Keep the result tied to the customer profile and Gmail message.
- Avoid creating a separate persistent OTP database.
- Continue loading the inbox when an individual message cannot be analyzed.

## User outcome

A manager reviewing a customer’s Gmail can quickly find a verification or sign-in code and use it while working with the customer’s account or an approved workflow.

## Decisions selected

### Scope

Detect and highlight OTPs in incoming customer Gmail messages. The feature does not send, copy, forward, or modify the message.

### Storage and isolation

OTP results must remain within the selected customer profile context. Detected values must not be stored in ordinary logs, shared between profiles, or exposed through an unscoped endpoint.

### Display behavior

The selected validation option is immediate plain-text display. The code does not require a reveal step. Because the code is sensitive, the UI must label it clearly and keep it visible only within the selected customer Gmail profile.

## Detection rules

- Detection must require OTP-related context such as “verification code,” “one-time password,” “security code,” “login code,” “authentication code,” or equivalent wording.
- Supported values may be numeric or alphanumeric when the message clearly identifies them as a code.
- Common dates, times, prices, phone numbers, job IDs, application IDs, and tracking numbers must not be detected without OTP context.
- When multiple candidates exist, the result must identify the chosen candidate and preserve the source location or excerpt needed for review.
- Ambiguous candidates should produce no detected OTP rather than a guess.
- Existing message classification must remain available alongside OTP detection.

## Constraints

- Detection is read-only.
- Gmail messages must not be edited, labeled, archived, deleted, or marked as read by this feature.
- The system must not automatically transmit the OTP to another service, recipient, or workflow.
- The source profile and message ID are required for every result.
- OTP values must not appear in ordinary application logs, analytics, error messages, or test output.
- The existing Codex Gmail isolation boundary must be preserved.

## Dependencies

- Phase 2 customer Gmail profiles and profile-scoped authorization.
- Phase 3 inbox messages, thread review, and dashboard rendering.
- A safe message-preview or body-parsing boundary.
- Typed detection results that can represent found, not found, and analysis failure states.

## Non-goals

- Storing OTPs for long-term history.
- Automatically copying OTPs to the clipboard.
- Automatically submitting OTPs to websites or forms.
- Sending or forwarding OTPs.
- Changing Gmail read, label, archive, or deletion state.
- Masking the value behind an additional reveal action in this selected version.
- Detecting codes from customer profiles other than the selected profile.
- Implementing reply drafting or controlled sending.
- Modifying another agent’s specifications or unrelated application code.

## Privacy and account-isolation rules

- Every result must include the customer profile identifier and source Gmail message identifier.
- A request for profile A must never inspect or return profile B’s messages or OTPs.
- OTP values must not be written to shared logs or global caches.
- Test fixtures must use synthetic codes and synthetic accounts.
- Results should be derived at display time or held only in the profile-scoped message record according to the approved retention policy.
- If a customer profile is paused, revoked, or disabled, its OTP display must not continue through stale cross-profile state.

## Context from the Codex constitution

codex/mission.md defines this as an isolated Gmail operations subproject with profile-scoped credentials, message review, privacy controls, and safe failure.

codex/tech-stack.md requires provider adapters that can be tested offline, typed domain models, profile-scoped persistence, redacted logging, and synthetic fixture tests.

## Integration boundary

This feature specification remains inside Codex-owned Gmail work. Any integration with another application must be a separate approved adapter task.
