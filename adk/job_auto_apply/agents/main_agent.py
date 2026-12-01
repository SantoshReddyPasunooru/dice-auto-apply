"""Main Google ADK coordinator.

This is the single composition root for the agent graph. Runtime callers may
still import ``job_auto_apply.agent`` through the compatibility facade.
"""

from ..config import Settings
from ..subagents import FallbackAgent, build_subagents
from ..tools import default_registry


MAIN_INSTRUCTION = """You are the Jobs AutoApply main coordinator. Preserve profile ownership, job URLs, provider IDs, run IDs, timestamps, and evidence. Delegate discovery, eligibility, materials, application planning, communications, and verification to the specialist agents. Proposals are never executions. Do not submit applications, send messages, write credentials, or perform destructive actions without explicit human approval and active mode. Return checkpoints and uncertainties."""


def build_root_agent(settings=None):
    """Build the ADK graph without importing provider or persistence code."""
    settings = settings or Settings.from_env()
    registry = default_registry()
    subagents = build_subagents(settings.model, registry.adk_tools())
    try:
        from google.adk.agents import LlmAgent
    except ImportError:
        return FallbackAgent("jobs_auto_apply_main", "Coordinates the Jobs AutoApply workflow.", MAIN_INSTRUCTION)
    return LlmAgent(
        name="jobs_auto_apply_main",
        model=settings.model,
        description="Coordinates safe, traceable job discovery and application workflows.",
        instruction=MAIN_INSTRUCTION,
        tools=registry.adk_tools(),
        sub_agents=subagents,
    )
