# Phase 6 — Release readiness and rollback evidence

Phase 6 adds the release gate around the migration. It makes readiness and
rollback evidence explicit without claiming that live provider/browser parity
has passed.

## Checks and tooling

- `GET /api/migration/readiness` returns a no-store report of required files,
  safety gates, secret paths, and remaining production evidence.
- `adk/job_auto_apply/release_checks.py` provides a non-destructive dry-run plan,
  an explicit-destination redacted backup operation, and a disposable restore
  rehearsal that preserves allow-listed identifiers without copying credentials.
- `backend/test/phase6-readiness.test.js` verifies that readiness checks never
  read secret values.
- `adk/tests/test_phase6.py` verifies dry-run non-mutation, identifier-preserving
  backups, credential exclusion, and overwrite protection.

Run the automated portions with:

```bash
PYTHONPATH=adk python3 -m unittest discover -s adk/tests -p 'test_*.py'
cd backend && npm run test:phase6
cd ../frontend && npm run build
```

To rehearse a restore using fresh destinations:

```bash
PYTHONPATH=adk python3 - <<'PY'
from datetime import datetime
from job_auto_apply.release_checks import create_backup, restore_backup

stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
backup = f'/private/tmp/dice-auto-apply-phase6-backup-{stamp}.json'
restored = f'/private/tmp/dice-auto-apply-phase6-restored-{stamp}.sqlite3'
create_backup('backend/data/app.db', backup)
print(restore_backup(backup, 'backend/data/app.db', restored))
PY
```

Live browser/provider parity remains a required evidence step in the rollout
runbook and is not simulated by these tests.
