"""Runtime configuration with safe defaults and no secret values."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    app_name: str = "jobs_auto_apply"
    model: str = "gemini-2.0-flash"
    default_mode: str = "shadow"
    max_tool_calls: int = 20
    session_db_path: str = "data/adk_sessions.sqlite3"

    @classmethod
    def from_env(cls):
        return cls(
            app_name=os.getenv("ADK_APP_NAME", cls.app_name),
            model=os.getenv("ADK_MODEL", cls.model),
            default_mode=os.getenv("ADK_DEFAULT_MODE", cls.default_mode),
            max_tool_calls=int(os.getenv("ADK_MAX_TOOL_CALLS", str(cls.max_tool_calls))),
            session_db_path=os.getenv("ADK_SESSION_DB_PATH", cls.session_db_path),
        )
