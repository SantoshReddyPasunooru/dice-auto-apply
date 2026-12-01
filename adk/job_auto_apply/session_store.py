"""Small durable session/checkpoint store independent of ADK's runner."""

import json
import os
import sqlite3
from typing import Any, Dict, Optional

from .contracts import AgentRunState, new_id, utc_now
from .policies import redact


class SessionStore:
    def __init__(self, path: str):
        self.path = path
        parent = os.path.dirname(path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        self._init_db()

    def _connect(self):
        connection = sqlite3.connect(self.path)
        connection.row_factory = sqlite3.Row
        return connection

    def _init_db(self):
        with self._connect() as db:
            db.executescript(
                """
                CREATE TABLE IF NOT EXISTS agent_sessions (
                    session_id TEXT PRIMARY KEY,
                    app_name TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    profile_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    state_json TEXT NOT NULL,
                    version INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS agent_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )

    def create(self, app_name: str, user_id: str, profile_id: str, request_id: str):
        session_id = new_id("session")
        state = AgentRunState(session_id=session_id, request_id=request_id)
        now = utc_now()
        with self._connect() as db:
            db.execute(
                "INSERT INTO agent_sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (session_id, app_name, user_id, profile_id, state.status, json.dumps(state.to_dict()), 0, now, now),
            )
        return state

    def get(self, session_id: str) -> Optional[AgentRunState]:
        with self._connect() as db:
            row = db.execute("SELECT state_json FROM agent_sessions WHERE session_id = ?", (session_id,)).fetchone()
        return AgentRunState(**json.loads(row["state_json"])) if row else None

    def save(self, state: AgentRunState, expected_version: Optional[int] = None):
        current = self.get(state.session_id)
        if not current:
            raise KeyError("unknown session: %s" % state.session_id)
        if expected_version is not None and current.version != expected_version:
            raise RuntimeError("session version conflict")
        state.version = current.version + 1
        state.updated_at = utc_now()
        with self._connect() as db:
            db.execute(
                "UPDATE agent_sessions SET status = ?, state_json = ?, version = ?, updated_at = ? WHERE session_id = ?",
                (state.status, json.dumps(redact(state.to_dict()), sort_keys=True), state.version, state.updated_at, state.session_id),
            )

    def append_event(self, session_id: str, event_type: str, payload: Dict[str, Any]):
        with self._connect() as db:
            db.execute(
                "INSERT INTO agent_events(session_id, event_type, payload_json, created_at) VALUES (?, ?, ?, ?)",
                (session_id, event_type, json.dumps(redact(payload), sort_keys=True), utc_now()),
            )

    def list_events(self, session_id: str):
        with self._connect() as db:
            rows = db.execute("SELECT event_type, payload_json, created_at FROM agent_events WHERE session_id = ? ORDER BY id", (session_id,)).fetchall()
        return [{"event_type": row["event_type"], "payload": json.loads(row["payload_json"]), "created_at": row["created_at"]} for row in rows]
