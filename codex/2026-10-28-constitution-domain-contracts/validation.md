# Constitution and Domain Contracts Validation

## Manager-Friendly Acceptance Checks

The phase is ready for review when:

1. A reviewer can identify the customer profile behind every Gmail operation.
2. A fake Gmail account can be connected through the adapter without requiring a real customer login.
3. A request repeated after an interruption does not create duplicate work or duplicate send attempts.
4. A request for one customer cannot use another customer's mailbox, identity, token, thread, or send context.
5. Logs and test output do not expose OAuth secrets, full email bodies, or real personal information.
6. The foundation clearly reports authorization, wrong-account, rate-limit, temporary-provider, permanent-provider, and invalid-input failures.
7. The offline test suite passes without Gmail credentials or network access.
8. No files outside the Codex feature directory are required for the feature specification or its tests.

## Contract Tests

Add offline tests with fake Gmail responses for:

- Customer profile context is required for every operation.
- Profile A cannot access profile B's mailbox or send context.
- The authenticated Gmail address must match the requested profile.
- Required Gmail permissions are checked and insufficient permissions fail clearly.
- Gmail message and thread identifiers are preserved.
- Repeated reads are stable and do not duplicate domain records.
- Repeated draft or send requests with the same idempotency key do not create duplicate side effects.
- Temporary and rate-limit failures can be retried according to policy.
- Permanent failures are returned without unsafe automatic retries.
- OAuth tokens, secrets, message bodies, and personal data are redacted from logs.
- Recruiter extraction results retain source identifiers without exposing raw content in ordinary output.

## API Adapter Checks

- Fake provider responses map into the domain contracts without leaking Gmail-specific objects beyond the adapter.
- Provider errors map to the documented error categories.
- Account mismatch is detected before any mailbox action is accepted.
- No default or global customer profile is used when profile context is missing.
- No live Gmail call occurs in the default test command.

## Privacy and Isolation Checks

- Search the feature directory and test output for real email addresses, OAuth tokens, client secrets, and unredacted message bodies.
- Run an explicit cross-profile test for read, write, draft, send, and audit operations.
- Confirm all feature files remain under `codex/2026-10-28-constitution-domain-contracts/`.
- Confirm no changes are made to `specs/`, `docs/superpowers/`, or unrelated application code.

## Failure and Retry Checks

- Simulate expired authorization and verify a safe, actionable failure.
- Simulate a wrong authenticated account and verify that the operation is rejected.
- Simulate rate limiting and verify bounded retry behavior.
- Simulate a repeated request and verify idempotent behavior.
- Simulate malformed provider data and verify validation failure without partial unsafe side effects.

## Merge Readiness

The branch can be merged only when the contract tests pass offline, all manager-friendly acceptance checks are satisfied, privacy and cross-profile checks pass, the initial Gmail adapter is covered by fakes, no permanent storage implementation has been introduced, and the changes remain isolated to the Codex feature scope.
