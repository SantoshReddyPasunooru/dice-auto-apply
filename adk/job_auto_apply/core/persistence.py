"""Persistence boundary that delegates to the tested snapshot implementation."""

from ..persistence_migration import snapshot_sqlite

__all__ = ['snapshot_sqlite']
