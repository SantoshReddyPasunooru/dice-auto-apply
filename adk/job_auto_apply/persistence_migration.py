"""Read-only, identifier-preserving persistence snapshot utilities."""

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Iterable, Optional

from .policies import redact


DEFAULT_TABLES = ("profiles", "resumes", "jobs", "runs", "service_runs", "service_events", "files", "gmail_threads", "apply_runs")


def _now():
    return datetime.now(timezone.utc).isoformat()


def snapshot_sqlite(path, tables: Iterable[str] = DEFAULT_TABLES, include_sensitive=False) -> Dict[str, object]:
    """Read a SQLite database without mutating it or exporting credential tables."""
    database = Path(path)
    if not database.exists():
        raise FileNotFoundError(str(database))
    result = {"schema_version": 1, "source": str(database), "created_at": _now(), "tables": {}}
    with sqlite3.connect(str(database)) as connection:
        connection.row_factory = sqlite3.Row
        existing = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        for table in tables:
            if table not in existing:
                continue
            rows = [dict(row) for row in connection.execute('SELECT * FROM "%s"' % table)]
            result["tables"][table] = [row if include_sensitive else redact(row) for row in rows]
    return result


def write_snapshot(snapshot: Dict[str, object], destination) -> None:
    """Write a new snapshot file; never overwrite an existing destination."""
    output = Path(destination)
    if output.exists():
        raise FileExistsError(str(output))
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(snapshot, indent=2, sort_keys=True) + "\n", encoding="utf-8")
