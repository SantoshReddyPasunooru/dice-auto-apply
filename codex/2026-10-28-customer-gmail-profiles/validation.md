# Customer Gmail Profiles Validation

## Manager-Friendly Acceptance Checks

The phase is ready for review when:

1. Two synthetic customer Gmail profiles can be created and remain independent.
2. Each profile can complete a simulated authorization flow for its own expected Gmail address.
3. A simulated wrong-account authorization is rejected before mailbox access is allowed.
4. An expired token can be refreshed through the credential-store boundary without exposing its value.
5. A revoked token moves only the affected profile to `revoked` and blocks its Gmail operations.
6. A paused or disabled profile cannot use Gmail until an approved lifecycle change restores access.
7. Health diagnostics clearly explain each profile's state without showing credentials or message content.
8. Required Gmail permissions are checked per operation and missing permissions fail safely.
9. The default test command uses no live Gmail credentials or network access.
10. All feature files and tests remain inside the Codex feature directory.

## Profile Lifecycle Tests

Add offline tests for:

- Creating two profiles with distinct identifiers and Gmail addresses.
- Moving a profile through pending, authorized, paused, revoked, and disabled states.
- Rejecting invalid or duplicate profile identity data according to the profile contract.
- Blocking Gmail operations for paused, revoked, and disabled profiles.
- Ensuring a state change for profile A does not change profile B.

## OAuth and Identity Tests

- Successful authorization for profile A stores credentials only under profile A.
- Successful authorization for profile B stores credentials only under profile B.
- An authorization response for the wrong Gmail address is rejected with an account-mismatch error.
- Missing required permissions are reported as an authorization error.
- An expired token refreshes through the fake credential provider.
- A revoked or invalid refresh result moves the affected profile to `revoked`.
- OAuth codes, tokens, and provider response secrets are absent from logs and health results.

## Credential Isolation Tests

- Reading profile A credentials with profile B's identifier returns no credentials or a safe isolation error.
- Writing or deleting profile A credentials cannot alter profile B's credentials.
- Every credential-store operation requires a non-empty profile identifier.
- The local fake store has no global or default credential slot.
- Revoking profile A invalidates only profile A credentials.

## Health Diagnostic Tests

- Authorized, pending, paused, revoked, and disabled profiles produce distinct safe diagnostics.
- A wrong-account result is visible as an actionable status without revealing the returned account's sensitive details.
- Missing permissions are listed without exposing authorization payloads.
- Last successful check belongs to the correct profile.
- Diagnostics never include access tokens, refresh tokens, client secrets, message bodies, or another profile's state.

## Failure and Retry Checks

- Simulate authorization denial and verify the profile remains safely pending.
- Simulate expired access with a valid refresh token and verify one bounded refresh attempt.
- Simulate revoked authorization and verify no unsafe retry loop occurs.
- Simulate wrong-account authentication and verify no mailbox operation follows it.
- Simulate a transient provider failure and verify the documented retry policy is applied.

## Merge Readiness

The branch can be merged only when the two-profile independence tests pass offline, wrong-account and revoked-token cases are covered, credential and diagnostic redaction checks pass, lifecycle blocking behavior is verified, no production secret-store or database migration has been introduced, and no files outside `codex/2026-10-28-customer-gmail-profiles/` were changed for this spec.
