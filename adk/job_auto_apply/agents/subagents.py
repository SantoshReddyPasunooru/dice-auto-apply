"""Specialist agent catalog.

The existing module remains the compatibility implementation. This facade
gives the new architecture one discoverable import path before prompts are
split into individual files in the next restructure slice.
"""

from ..subagents import AgentSpec, FallbackAgent, SUBAGENT_SPECS, build_subagents

__all__ = ["AgentSpec", "FallbackAgent", "SUBAGENT_SPECS", "build_subagents"]
