"""Typed contracts shared by the main agent, sub-agents, and tools."""

import json
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def new_id(prefix):
    return "%s_%s" % (prefix, uuid.uuid4().hex)


@dataclass
class AgentRequest:
    goal: str
    profile_id: str
    job_url: Optional[str] = None
    run_id: Optional[str] = None
    mode: str = "shadow"
    request_id: str = field(default_factory=lambda: new_id("req"))
    session_id: Optional[str] = None

    def to_dict(self):
        return asdict(self)


@dataclass
class HandoffEnvelope:
    request_id: str
    source_agent: str
    target_agent: str
    status: str
    payload: Dict[str, Any]
    trace_id: str
    required_approval: bool = False
    created_at: str = field(default_factory=utc_now)

    def to_dict(self):
        return asdict(self)

    def to_json(self):
        return json.dumps(self.to_dict(), sort_keys=True)


@dataclass
class AgentRunState:
    session_id: str
    request_id: str
    phase: str = "intake"
    status: str = "created"
    checkpoint: str = ""
    version: int = 0
    data: Dict[str, Any] = field(default_factory=dict)
    updated_at: str = field(default_factory=utc_now)

    def to_dict(self):
        return asdict(self)


@dataclass
class ToolResult:
    tool_name: str
    ok: bool
    data: Dict[str, Any] = field(default_factory=dict)
    error: Optional[str] = None
    trace_id: Optional[str] = None

    def to_dict(self):
        return asdict(self)


@dataclass
class ToolInvocation:
    tool_name: str
    arguments: Dict[str, Any]
    request_id: str
    approval_token: Optional[str] = None
