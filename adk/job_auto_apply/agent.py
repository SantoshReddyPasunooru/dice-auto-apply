"""Compatibility export for the Phase 7 agent composition root."""

from .agents.main_agent import MAIN_INSTRUCTION, build_root_agent


root_agent = build_root_agent()
