from __future__ import annotations

import hashlib
import json
import sqlite3
from pathlib import Path

from .models import Evidence, FieldValue


def _profile(value: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("profile_id is required")
    return value.strip()


class RecruiterStore:
    def __init__(self, path: str | Path):
        self.db = sqlite3.connect(str(path), isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS recruiter_fields (
                profile_id TEXT NOT NULL,
                recruiter_id TEXT NOT NULL,
                field_name TEXT NOT NULL,
                value TEXT NOT NULL,
                confidence REAL NOT NULL,
                state TEXT NOT NULL,
                evidence TEXT NOT NULL,
                PRIMARY KEY (profile_id, recruiter_id, field_name, value)
            );
            CREATE INDEX IF NOT EXISTS recruiter_profile ON recruiter_fields(profile_id, recruiter_id);
        """)

    def close(self) -> None:
        self.db.close()

    def _id(self, fields: dict[str, FieldValue | list[FieldValue]]) -> str:
        email = fields.get("email")
        if isinstance(email, FieldValue):
            return f"email:{email.value.lower()}"
        name = fields.get("name")
        company = fields.get("company")
        phone = fields.get("phone")
        key = "|".join([
            name.value.lower() if isinstance(name, FieldValue) else "",
            company.value.lower() if isinstance(company, FieldValue) else "",
            phone.value if isinstance(phone, FieldValue) else "",
        ])
        if not key.strip("|"):
            return ""
        return "composite:" + hashlib.sha256(key.encode()).hexdigest()[:24]

    def upsert(self, profile_id: str, fields: dict[str, FieldValue | list[FieldValue]]) -> str | None:
        profile_id = _profile(profile_id)
        recruiter_id = self._id(fields)
        if not recruiter_id:
            return None
        self.db.execute("BEGIN IMMEDIATE")
        try:
            for field_name, candidate in fields.items():
                candidates = candidate if isinstance(candidate, list) else [candidate]
                for value in candidates:
                    if not isinstance(value, FieldValue) or not value.value:
                        continue
                    evidence = [item.__dict__ for item in value.evidence]
                    self.db.execute("""
                        INSERT INTO recruiter_fields VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(profile_id, recruiter_id, field_name, value) DO UPDATE SET
                            confidence=MAX(recruiter_fields.confidence, excluded.confidence),
                            evidence=excluded.evidence
                    """, (profile_id, recruiter_id, field_name, value.value, value.confidence,
                          value.state, json.dumps(evidence)))
            self.db.execute("COMMIT")
        except Exception:
            self.db.execute("ROLLBACK")
            raise
        return recruiter_id

    def records(self, profile_id: str) -> list[dict]:
        profile_id = _profile(profile_id)
        rows = self.db.execute("""
            SELECT * FROM recruiter_fields
            WHERE profile_id = ? ORDER BY recruiter_id, field_name, value
        """, (profile_id,)).fetchall()
        grouped: dict[str, dict] = {}
        for row in rows:
            record = grouped.setdefault(row["recruiter_id"], {
                "profile_id": profile_id,
                "recruiter_id": row["recruiter_id"],
                "fields": {},
                "conflicts": {},
            })
            evidence = tuple(Evidence(**item) for item in json.loads(row["evidence"]))
            field = {
                "value": row["value"], "confidence": row["confidence"],
                "state": row["state"], "evidence": [item.__dict__ for item in evidence],
            }
            if row["field_name"] in record["fields"]:
                record["conflicts"].setdefault(row["field_name"], []).append(field)
                record["fields"][row["field_name"]]["state"] = "conflict"
            else:
                record["fields"][row["field_name"]] = field
        return list(grouped.values())
