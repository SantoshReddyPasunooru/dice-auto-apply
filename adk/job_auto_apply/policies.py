"""Central authorization and redaction policy for ADK tools."""

import re
from dataclasses import dataclass
from typing import Any, Dict

from .contracts import AgentRequest, ToolInvocation


class GuardrailViolation(ValueError):
    pass


@dataclass(frozen=True)
class PolicyDecision:
    allowed: bool
    reason: str


SECRET_KEYS = re.compile(r"(password|secret|token|api[_-]?key|authorization|cookie|client[_-]?secret)", re.I)
SECRET_VALUE = re.compile(r"^(?:sk-|ya29\.|ghp_|Bearer\s+|AIza)[A-Za-z0-9_.\-/]+$", re.I)


def redact(value: Any):
    if isinstance(value, dict):
        return {key: "[REDACTED]" if SECRET_KEYS.search(str(key)) else redact(item) for key, item in value.items()}
    if isinstance(value, list):
        return [redact(item) for item in value]
    if isinstance(value, str) and SECRET_VALUE.match(value):
        return "[REDACTED]"
    return value


def validate_request(request: AgentRequest):
    if not request.goal.strip():
        raise GuardrailViolation("goal is required")
    if not request.profile_id.strip():
        raise GuardrailViolation("profile_id is required for profile ownership")
    if request.mode not in ("shadow", "active", "off"):
        raise GuardrailViolation("mode must be shadow, active, or off")


def authorize_tool(invocation: ToolInvocation, risk: str, requires_approval: bool, request: AgentRequest) -> PolicyDecision:
    if request.mode == "off":
        return PolicyDecision(False, "agent execution is disabled")
    if any(SECRET_KEYS.search(str(key)) for key in invocation.arguments):
        return PolicyDecision(False, "secret-bearing arguments are not accepted by ADK tools")
    if risk in ("send", "submit", "credential_write", "destructive"):
        if request.mode != "active":
            return PolicyDecision(False, "high-impact actions require active mode")
        if not invocation.approval_token:
            return PolicyDecision(False, "explicit human approval is required")
    if requires_approval and not invocation.approval_token:
        return PolicyDecision(False, "tool requires explicit human approval")
    return PolicyDecision(True, "allowed")
