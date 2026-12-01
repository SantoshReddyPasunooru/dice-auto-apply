# Staged rollout and rollback runbook

## Before rollout

1. Confirm the backup branch and current migration commit are recorded.
2. Run `GET /api/migration/readiness` as an authenticated admin and save the
   JSON report outside the repository.
3. Run the Python dry-run plan against the intended database path.
4. Create a fresh redacted snapshot to a new, operator-approved destination;
   never overwrite an existing snapshot.
5. Restore the snapshot into a disposable SQLite database and verify profile,
   job, run, file, thread, and provider identifiers.
6. Execute a disposable-account browser/provider parity run. Do not use a live
   submission or recruiter send as a test.
7. Confirm the operator, rollback window, and stop conditions.

## Staged rollout

1. Keep the existing workflow as the fallback path.
2. Enable ADK runs in shadow mode for one profile.
3. Compare run IDs, job URLs, profile ownership, checkpoints, browser evidence,
   and final status against the existing workflow.
4. Expand to a small set of profiles only after the parity checklist is signed.
5. Keep high-impact actions behind active mode, explicit approval, and
   independent verification.

## Stop conditions

- Any profile/job/run identifier mismatch.
- Missing or unverifiable browser evidence.
- An approval, pause, cancel, or retry action is not reflected in both state and
  audit events.
- A secret appears in an event, log, UI payload, or snapshot.
- A legacy workflow loses data or becomes unavailable.

## Rollback

1. Disable new ADK run creation at the API/UI boundary.
2. Pause or cancel non-terminal ADK runs; do not delete their events.
3. Restore the last verified snapshot only through the approved database
   procedure, preserving the original database as an immutable artifact.
4. Resume the existing legacy workflow and verify its health endpoint and a
   read-only profile/job lookup.
5. Record the rollback reason, affected request/run IDs, evidence paths, and
   follow-up owner in the release record.
