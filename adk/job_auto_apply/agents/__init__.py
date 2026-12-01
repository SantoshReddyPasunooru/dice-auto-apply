"""Google ADK agents grouped by responsibility."""

from .main_agent import MAIN_INSTRUCTION, build_root_agent
from ..subagents import SUBAGENT_SPECS, build_subagents

__all__ = ["MAIN_INSTRUCTION", "SUBAGENT_SPECS", "build_root_agent", "build_subagents"]
