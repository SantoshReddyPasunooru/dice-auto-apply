# Phase 3 — Data, secrets, and integration parity

Phase 3 adds migration-safe foundations around the existing application. It does
not move live credentials, rewrite the production database, or replace provider
and browser workflows.

## Implemented

- `adk/job_auto_apply/secret_inventory.py` discovers environment variable names
  and marks secret-like names without reading values.
- `adk/job_auto_apply/persistence_migration.py` creates read-only SQLite
  snapshots while preserving row identifiers and excluding credential tables by
  default.
- `adk/job_auto_apply/audit.py` writes append-only, redacted JSONL events with
  trace/request/session/profile/run correlation fields.
- `adk/job_auto_apply/capabilities.py` catalogs existing provider/browser
  capabilities and supplies a callable adapter boundary for later wiring.

The next phase can connect these adapters to the Node backend and existing
Python workflows after parity fixtures and approval gates are in place.
