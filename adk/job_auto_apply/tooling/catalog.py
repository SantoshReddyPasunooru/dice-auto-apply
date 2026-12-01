"""Human-readable ADK tool catalog generated from the guarded registry."""

from .discovery import discover_tools


def tool_catalog():
    return discover_tools()['tools']
