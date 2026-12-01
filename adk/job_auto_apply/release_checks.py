"""Explicit, non-destructive release checks for backup and rollback rehearsal."""

from pathlib import Path
from typing import Dict

from .persistence_migration import restore_snapshot, snapshot_sqlite, write_snapshot


def dry_run_plan(source_db, destination):
    """Return the intended backup actions without touching either path."""
    return {
        "mode": "dry_run",
        "source_db": str(Path(source_db)),
        "destination": str(Path(destination)),
        "actions": [
            "open source database read-only",
            "export allow-listed tables with identifiers preserved",
            "redact sensitive values and exclude credential tables",
            "refuse to overwrite destination",
            "verify snapshot can be parsed before rollout",
        ],
    }


def create_backup(source_db, destination):
    """Create a new redacted snapshot at an explicit destination."""
    snapshot = snapshot_sqlite(source_db)
    write_snapshot(snapshot, destination)
    return {"destination": str(destination), "table_counts": {name: len(rows) for name, rows in snapshot["tables"].items()}}


def restore_backup(snapshot, schema_source, destination):
    """Restore and count a redacted snapshot in a new disposable database."""
    return restore_snapshot(snapshot, schema_source, destination)
