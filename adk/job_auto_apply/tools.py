"""Explicitly registered, low-risk Phase 2 tools and ADK tool adapters."""

from dataclasses import dataclass
from typing import Any, Callable, Dict, Iterable, List, Optional

from .contracts import AgentRequest, ToolInvocation, ToolResult, new_id
from .policies import authorize_tool


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    risk: str
    handler: Callable[..., Dict[str, Any]]
    requires_approval: bool = False


class ToolRegistry:
    def __init__(self, specs: Optional[Iterable[ToolSpec]] = None):
        self._specs = {spec.name: spec for spec in (specs or [])}

    def register(self, spec: ToolSpec):
        if spec.name in self._specs:
            raise ValueError("duplicate tool: %s" % spec.name)
        self._specs[spec.name] = spec

    def names(self):
        return sorted(self._specs)

    def discover(self):
        return [{"name": spec.name, "description": spec.description, "risk": spec.risk, "requires_approval": spec.requires_approval} for spec in self._specs.values()]

    def execute(self, invocation: ToolInvocation, request: AgentRequest):
        spec = self._specs.get(invocation.tool_name)
        if not spec:
            return ToolResult(invocation.tool_name, False, error="unknown tool", trace_id=new_id("trace"))
        decision = authorize_tool(invocation, spec.risk, spec.requires_approval, request)
        if not decision.allowed:
            return ToolResult(invocation.tool_name, False, error=decision.reason, trace_id=new_id("trace"))
        try:
            return ToolResult(invocation.tool_name, True, data=spec.handler(**invocation.arguments), trace_id=new_id("trace"))
        except Exception as error:
            return ToolResult(invocation.tool_name, False, error=str(error), trace_id=new_id("trace"))

    def adk_tools(self) -> List[Callable[..., Dict[str, Any]]]:
        return [spec.handler for spec in self._specs.values()]


def get_migration_inventory() -> Dict[str, Any]:
    return {"phase": 2, "status": "foundation", "source_of_truth": "docs/migration/phase-1", "side_effects": False}


def propose_next_step(goal: str, current_phase: str = "intake") -> Dict[str, Any]:
    return {"goal": goal, "current_phase": current_phase, "proposal_only": True, "next_step": "collect verified context"}


def request_human_approval(action: str, reason: str) -> Dict[str, Any]:
    return {"action": action, "reason": reason, "approval_required": True, "approval_request_id": new_id("approval")}


def default_registry():
    return ToolRegistry([
        ToolSpec("get_migration_inventory", "Read the migration inventory and invariants.", "read", get_migration_inventory),
        ToolSpec("propose_next_step", "Create a proposal without executing an external action.", "draft", propose_next_step),
        ToolSpec("request_human_approval", "Create an approval request for a guarded action.", "draft", request_human_approval),
    ])
