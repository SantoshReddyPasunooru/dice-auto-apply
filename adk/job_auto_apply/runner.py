"""Framework-independent lifecycle wrapper used by future API adapters."""

from .config import Settings
from .contracts import AgentRequest, ToolInvocation
from .policies import validate_request
from .session_store import SessionStore
from .tools import default_registry


class AgentRuntime:
    def __init__(self, settings=None, store=None, registry=None):
        self.settings = settings or Settings.from_env()
        self.store = store or SessionStore(self.settings.session_db_path)
        self.registry = registry or default_registry()

    def start(self, request: AgentRequest, user_id="local"):
        validate_request(request)
        state = self.store.create(self.settings.app_name, user_id, request.profile_id, request.request_id)
        request.session_id = state.session_id
        self.store.append_event(state.session_id, "run_started", request.to_dict())
        return state

    def checkpoint(self, state, phase, checkpoint, data=None):
        state.phase = phase
        state.checkpoint = checkpoint
        state.status = "running"
        state.data.update(data or {})
        self.store.save(state, expected_version=state.version)
        self.store.append_event(state.session_id, "checkpoint", state.to_dict())
        return state

    def execute_tool(self, request, invocation):
        result = self.registry.execute(invocation, request)
        self.store.append_event(request.session_id or request.request_id, "tool_result", result.to_dict())
        return result
