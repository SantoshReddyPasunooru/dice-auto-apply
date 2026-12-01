"""Sub-agent catalog and ADK-compatible builders."""

from dataclasses import dataclass
from typing import Any, Dict, List


@dataclass(frozen=True)
class AgentSpec:
    name: str
    description: str
    instruction: str
    tools: tuple = ()


SUBAGENT_SPECS = (
    AgentSpec("job_discovery_agent", "Find and normalize job opportunities.", "Discover jobs and return traceable URLs and provider IDs. Never apply."),
    AgentSpec("eligibility_agent", "Evaluate fit and eligibility.", "Assess requirements using only supplied evidence. Return reasons and uncertainties."),
    AgentSpec("profile_materials_agent", "Prepare profile, answers, and resume proposals.", "Draft materials without changing source files or submitting applications."),
    AgentSpec("application_agent", "Coordinate guarded browser application steps.", "Prepare an application plan. Stop before submission and require human approval."),
    AgentSpec("communication_agent", "Draft recruiter and Gmail communication.", "Draft messages and require explicit approval before sending."),
    AgentSpec("verification_reporting_agent", "Verify outcomes and produce evidence.", "Independently verify state, preserve proof, and report discrepancies."),
)


@dataclass(frozen=True)
class FallbackAgent:
    name: str
    description: str
    instruction: str


def build_subagents(model: str, tools: List[Any]):
    try:
        from google.adk.agents import LlmAgent
    except ImportError:
        return [FallbackAgent(spec.name, spec.description, spec.instruction) for spec in SUBAGENT_SPECS]
    return [LlmAgent(name=spec.name, model=model, description=spec.description, instruction=spec.instruction, tools=tools) for spec in SUBAGENT_SPECS]
