"""Named specialist boundaries for the ADK graph.

Each module exports a description-only spec today; execution remains guarded by
the existing registry until the corresponding provider adapter is migrated.
"""

from .catalog import SPECIALIST_NAMES, specialist_catalog

__all__ = ["SPECIALIST_NAMES", "specialist_catalog"]
