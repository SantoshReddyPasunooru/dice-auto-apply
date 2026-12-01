"""Cross-cutting ADK contracts and policies with no provider dependencies."""

from .contracts import AgentEvent, ErrorEnvelope

__all__ = ["AgentEvent", "ErrorEnvelope"]
