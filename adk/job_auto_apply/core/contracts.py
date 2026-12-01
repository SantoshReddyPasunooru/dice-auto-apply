"""Small, serializable contracts shared across agents and adapters."""

from dataclasses import dataclass, field
from typing import Any, Dict

from ..contracts import utc_now


@dataclass(frozen=True)
class AgentEvent:
    """An append-only lifecycle event; payloads must already be redacted."""

    event_type: str
    run_id: str
    phase: str
    payload: Dict[str, Any] = field(default_factory=dict)
    created_at: str = field(default_factory=utc_now)


@dataclass(frozen=True)
class ErrorEnvelope:
    """Stable error shape for the agent, backend, and UI boundaries."""

    code: str
    message: str
    retryable: bool = False
    details: Dict[str, Any] = field(default_factory=dict)
