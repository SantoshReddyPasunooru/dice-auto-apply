# Customer Gmail Profiles Requirements

## Selected Scope

This feature adds customer Gmail profile registration and lifecycle management, per-profile OAuth setup, token handling, scope checks, account-identity verification, and profile-scoped health diagnostics. It uses an isolated credential-store abstraction with local fake storage for tests.

## User Outcome

An administrator can manage Gmail access for each customer independently. The system can tell whether a customer's Gmail account is pending, authorized, paused, revoked, or disabled, and it will refuse to operate when the authenticated account does not match the customer profile.

## Decisions

- **Scope choice:** Include profile lifecycle, OAuth, token handling, identity checks, permissions, and health diagnostics.
- **Credential choice:** Use an isolated profile-scoped credential-store abstraction with local test storage. Defer the production secret-manager decision.
- **Validation choice:** Require two synthetic profiles to authenticate and operate independently, including wrong-account and revoked-token cases.
- **Branch:** `codex/customer-gmail-profiles`.
- **Spec directory:** `codex/2026-10-28-customer-gmail-profiles/`.

## Profile Lifecycle

Each profile must have one of these states:

- `pending`: profile exists but has not completed authorization.
- `authorized`: the expected Gmail account is authorized and required permissions are available.
- `paused`: access is intentionally stopped and can be resumed by an approved action.
- `revoked`: Google authorization is no longer valid and requires a new authorization flow.
- `disabled`: the profile is permanently inactive until an explicit administrative decision changes it.

State changes must be profile-scoped, auditable, and validated. A profile in `paused`, `revoked`, or `disabled` state must not perform Gmail operations.

## Profile Data Requirements

The profile contract must support:

- Stable customer profile identifier.
- Expected Gmail address, normalized for comparison.
- Display name or customer label.
- Current lifecycle state.
- Granted Gmail permission scopes without exposing credentials.
- Last successful health check time.
- Safe health problem code and human-readable summary.
- Created and updated timestamps.

## OAuth and Identity Requirements

- Start OAuth for one explicit customer profile at a time.
- Request only the approved Gmail permissions needed by the phase.
- Store tokens only through the profile-scoped credential-store abstraction.
- Verify the Gmail address returned by Google matches the expected profile address.
- Reject wrong-account authorization before any mailbox operation is accepted.
- Handle expired tokens through refresh when a refresh token is available.
- Treat revoked, invalid, or unusable tokens as a safe `revoked` state requiring reauthorization.
- Never put token values, client secrets, authorization codes, or message content in logs or diagnostics.

## Credential-Store Requirements

- Require a profile identifier for every read, write, refresh, and delete operation.
- Prevent access to credentials without the matching profile context.
- Keep the interface independent from SQLite, filesystem layout, or a managed secret provider.
- Provide a local fake implementation for offline tests only.
- Support deleting or invalidating credentials when a profile is revoked or disabled.

## Health Diagnostic Requirements

Health results must identify:

- Profile identifier and expected Gmail address.
- Lifecycle state.
- Whether required permissions are available.
- Whether the authenticated address matches.
- Last successful check, when available.
- A safe reason for pending, paused, revoked, or disabled states.

Health results must not include tokens, secrets, raw OAuth responses, full message bodies, or data from another profile.

## Dependencies

- Phase 1 contracts and Gmail adapter in `codex/2026-10-28-constitution-domain-contracts/`.
- `codex/mission.md` for ownership, isolation, and privacy rules.
- `codex/tech-stack.md` for technology and provider-boundary constraints.

## Non-Goals

- Inbox synchronization, thread timelines, message classification, recruiter extraction, reply drafting, or email sending.
- Permanent database schema or production secret-manager selection.
- Existing dashboard integration or changes outside `codex/`.
- Live customer authorization in automated tests.

## Context for Reviewers

This is the first phase that gives Gmail accounts a managed identity and lifecycle. Later inbox and reply features must consume these profile contracts instead of creating their own credential or account-selection logic.
