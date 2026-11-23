"""Compatibility boundary: old Workday automation is archived and disabled.

Use Company apply → Open job and sign in (Stage 1). Application filling and
submission are deliberately unavailable until subsequent stages are reviewed.
"""
from pathlib import Path

_MESSAGE = "Legacy Workday automation is disabled. Use Company apply → Open job and sign in. This stage stops before application filling."

async def _fill_workday(*args, **kwargs):
    raise RuntimeError(_MESSAGE)

async def setup_workday_session(*args, **kwargs):
    raise RuntimeError(_MESSAGE)

def _workday_session_file(user_data: Path, tenant: str) -> Path:
    return user_data / f"workday_session_{tenant}.json"

def _workday_session_exists(*args, **kwargs):
    return False
