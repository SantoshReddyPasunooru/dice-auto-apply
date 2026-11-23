"""Profile-scoped SQLite store; message changes and cursor commit together."""

from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .models import Change, InboxMessage, SyncStatus


def _profile_id(value: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("profile_id is required")
    return value.strip()


class SQLiteInboxStore:
    def __init__(self, path: str | Path, excerpt_days: int = 7):
        if excerpt_days < 0:
            raise ValueError("excerpt_days must be nonnegative")
        self.excerpt_days = excerpt_days
        if str(path) != ":memory:":
            target = Path(path)
            target.parent.mkdir(parents=True, exist_ok=True)
            fd = os.open(target, os.O_CREAT | os.O_RDWR, 0o600)
            os.close(fd)
            os.chmod(target, 0o600)
        # Auto-sync and dashboard review are separate short-lived Python
        # processes. Wait briefly for a writer to finish instead of surfacing a
        # generic inbox outage to the administrator.
        self.db = sqlite3.connect(str(path), isolation_level=None, timeout=15.0)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA busy_timeout = 15000")
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS sync_state (
                profile_id TEXT PRIMARY KEY, cursor TEXT, last_success_at TEXT,
                status TEXT NOT NULL, problem_code TEXT, history_gap INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS messages (
                profile_id TEXT NOT NULL, message_id TEXT NOT NULL, thread_id TEXT NOT NULL,
                sender TEXT NOT NULL, recipients TEXT NOT NULL, subject TEXT NOT NULL,
                received_at TEXT NOT NULL, direction TEXT NOT NULL, label_ids TEXT NOT NULL,
                excerpt TEXT, excerpt_expires_at TEXT, category TEXT NOT NULL,
                reason TEXT NOT NULL, source_message_id TEXT NOT NULL,
                rule_version TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (profile_id, message_id)
            );
            CREATE INDEX IF NOT EXISTS messages_thread ON messages(profile_id, thread_id, received_at, message_id);
        """)

    def close(self) -> None:
        self.db.close()

    def status(self, profile_id: str) -> SyncStatus:
        profile_id = _profile_id(profile_id)
        row = self.db.execute("SELECT * FROM sync_state WHERE profile_id = ?", (profile_id,)).fetchone()
        if not row:
            return SyncStatus(profile_id, None, None, "never_synced", None, False)
        return SyncStatus(profile_id, row["cursor"], datetime.fromisoformat(row["last_success_at"]) if row["last_success_at"] else None, row["status"], row["problem_code"], bool(row["history_gap"]))

    def apply(self, profile_id: str, changes: list[Change], cursor: str, *, history_gap: bool = False) -> None:
        profile_id = _profile_id(profile_id)
        if not cursor:
            raise ValueError("history cursor is required")
        now = datetime.now(timezone.utc)
        expires = (now + timedelta(days=self.excerpt_days)).isoformat() if self.excerpt_days else now.isoformat()
        self.purge_expired(profile_id)
        self.db.execute("BEGIN IMMEDIATE")
        try:
            for change in changes:
                if change.kind == "delete":
                    self.db.execute("UPDATE messages SET deleted = 1, excerpt = NULL, excerpt_expires_at = NULL WHERE profile_id = ? AND message_id = ?", (profile_id, change.message_id))
                    continue
                message = change.message
                if message is None or message.profile_id != profile_id or message.message_id != change.message_id:
                    raise ValueError("message must belong to the requested profile")
                label = message.classification
                self.db.execute("""
                    INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
                    ON CONFLICT(profile_id, message_id) DO UPDATE SET
                        thread_id=excluded.thread_id, sender=excluded.sender,
                        recipients=excluded.recipients, subject=excluded.subject,
                        received_at=excluded.received_at, direction=excluded.direction,
                        label_ids=excluded.label_ids,
                        excerpt=CASE WHEN messages.excerpt IS NULL AND messages.excerpt_expires_at IS NULL
                            THEN NULL ELSE excluded.excerpt END,
                        excerpt_expires_at=CASE
                            WHEN messages.excerpt IS NULL AND messages.excerpt_expires_at IS NULL THEN NULL
                            WHEN messages.excerpt IS excluded.excerpt THEN messages.excerpt_expires_at
                            ELSE excluded.excerpt_expires_at END,
                        category=excluded.category, reason=excluded.reason,
                        source_message_id=excluded.source_message_id,
                        rule_version=excluded.rule_version, deleted=0
                """, (profile_id, message.message_id, message.thread_id, message.sender,
                      json.dumps(message.recipients), message.subject, message.received_at.isoformat(),
                      message.direction, json.dumps(message.label_ids), message.excerpt,
                      expires, label.category, label.reason, label.source_message_id, label.rule_version))
            self.db.execute("""
                INSERT INTO sync_state VALUES (?, ?, ?, 'ready', NULL, ?)
                ON CONFLICT(profile_id) DO UPDATE SET cursor=excluded.cursor,
                    last_success_at=excluded.last_success_at, status='ready',
                    problem_code=NULL, history_gap=excluded.history_gap
            """, (profile_id, cursor, now.isoformat(), int(history_gap)))
            self.db.execute("COMMIT")
        except Exception:
            self.db.execute("ROLLBACK")
            raise

    def mark_problem(self, profile_id: str, code: str, *, history_gap: bool = False) -> None:
        profile_id = _profile_id(profile_id)
        if not code or not code.replace("_", "").isalnum():
            raise ValueError("safe problem code is required")
        self.db.execute("""
            INSERT INTO sync_state (profile_id, status, problem_code, history_gap)
            VALUES (?, 'error', ?, ?)
            ON CONFLICT(profile_id) DO UPDATE SET status='error', problem_code=excluded.problem_code,
                history_gap=MAX(sync_state.history_gap, excluded.history_gap)
        """, (profile_id, code, int(history_gap)))

    def messages(self, profile_id: str) -> list[dict]:
        profile_id = _profile_id(profile_id)
        self.purge_expired(profile_id)
        rows = self.db.execute("""
            SELECT * FROM messages WHERE profile_id = ? AND deleted = 0
            ORDER BY received_at, message_id
        """, (profile_id,)).fetchall()
        return [{**dict(row), "recipients": tuple(json.loads(row["recipients"])),
                 "label_ids": tuple(json.loads(row["label_ids"])), "deleted": bool(row["deleted"])} for row in rows]

    def recent_message_ids(self, profile_id: str, limit: int) -> list[str]:
        profile_id = _profile_id(profile_id)
        if limit < 1:
            raise ValueError("limit must be positive")
        rows = self.db.execute("""
            SELECT message_id FROM messages WHERE profile_id = ? AND deleted = 0
            ORDER BY received_at DESC, message_id DESC LIMIT ?
        """, (profile_id, limit)).fetchall()
        return [row["message_id"] for row in rows]

    def purge_expired(self, profile_id: str) -> None:
        profile_id = _profile_id(profile_id)
        self.db.execute("""
            UPDATE messages SET excerpt = NULL, excerpt_expires_at = NULL
            WHERE profile_id = ? AND excerpt_expires_at <= ?
        """, (profile_id, datetime.now(timezone.utc).isoformat()))

    def delete_profile(self, profile_id: str) -> None:
        profile_id = _profile_id(profile_id)
        self.db.execute("BEGIN IMMEDIATE")
        try:
            self.db.execute("DELETE FROM messages WHERE profile_id = ?", (profile_id,))
            self.db.execute("DELETE FROM sync_state WHERE profile_id = ?", (profile_id,))
            self.db.execute("COMMIT")
        except Exception:
            self.db.execute("ROLLBACK")
            raise
