"""Append-only, redacted audit events for cross-runtime observability."""

import json
import os
import threading
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from .policies import redact


def _now():
    return datetime.now(timezone.utc).isoformat()


@dataclass
class AuditEvent:
    event_type: str
    component: str
    status: str
    trace_id: str = field(default_factory=lambda: "trace_" + uuid.uuid4().hex)
    request_id: Optional[str] = None
    session_id: Optional[str] = None
    profile_id: Optional[str] = None
    run_id: Optional[str] = None
    data: Dict[str, Any] = field(default_factory=dict)
    created_at: str = field(default_factory=_now)

    def to_dict(self):
        payload = asdict(self)
        payload["data"] = redact(payload["data"])
        return payload


class AuditLog:
    def __init__(self, path):
        self.path = path
        parent = os.path.dirname(path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        self._lock = threading.Lock()

    def append(self, event: AuditEvent):
        payload = json.dumps(event.to_dict(), sort_keys=True)
        with self._lock:
            with open(self.path, "a", encoding="utf-8") as stream:
                stream.write(payload + "\n")
        return event

    def read(self):
        if not os.path.exists(self.path):
            return []
        with open(self.path, encoding="utf-8") as stream:
            return [json.loads(line) for line in stream if line.strip()]
