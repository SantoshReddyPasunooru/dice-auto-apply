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


def restore_snapshot(snapshot_path, schema_source, destination, tables: Iterable[str] = DEFAULT_TABLES) -> Dict[str, object]:
    """Restore an allow-listed snapshot into a new disposable SQLite database.

    The source database is opened read-only and is used only for table schemas.
    The destination must not already exist. Credential tables are never copied,
    and only columns present in both the snapshot and source schema are inserted.
    This makes rollback rehearsal safe without touching the production database.
    """
    snapshot_file = Path(snapshot_path)
    schema_file = Path(schema_source)
    output = Path(destination)
    if not snapshot_file.exists():
        raise FileNotFoundError(str(snapshot_file))
    if not schema_file.exists():
        raise FileNotFoundError(str(schema_file))
    if output.exists():
        raise FileExistsError(str(output))

    snapshot = json.loads(snapshot_file.read_text(encoding="utf-8"))
    if not isinstance(snapshot, dict) or not isinstance(snapshot.get("tables"), dict):
        raise ValueError("snapshot must contain a tables object")

    output.parent.mkdir(parents=True, exist_ok=True)
    counts = {}
    with sqlite3.connect(f"file:{schema_file}?mode=ro", uri=True) as source, sqlite3.connect(str(output)) as target:
        source.row_factory = sqlite3.Row
        schema_rows = source.execute(
            "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL"
        ).fetchall()
        schema = {row["name"]: row["sql"] for row in schema_rows}
        for table in tables:
            rows = snapshot["tables"].get(table, [])
            if not rows or table not in schema:
                continue
            target.execute(schema[table])
            source_columns = [row["name"] for row in source.execute(f'PRAGMA table_info("{table}")').fetchall()]
            columns = [column for column in source_columns if column in rows[0]]
            if not columns:
                counts[table] = 0
                continue
            placeholders = ", ".join("?" for _ in columns)
            quoted = ", ".join(f'"{column}"' for column in columns)
            target.executemany(
                f'INSERT INTO "{table}" ({quoted}) VALUES ({placeholders})',
                [[row.get(column) for column in columns] for row in rows],
            )
            counts[table] = len(rows)
        target.commit()
    return {"destination": str(output), "table_counts": counts}
