"""Read-only tool catalog discovery.

Discovery exposes metadata only. Execution remains owned by the existing
policy-enforcing registry in ``job_auto_apply.tools``.
"""

from typing import Any, Dict

from ..tools import default_registry


def discover_tools() -> Dict[str, Any]:
    """Return stable, sorted tool metadata without invoking a handler."""
    registry = default_registry()
    return {"tools": sorted(registry.discover(), key=lambda item: item["name"]), "read_only": True}
