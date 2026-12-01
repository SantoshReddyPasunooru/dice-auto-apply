import os
import tempfile
import unittest

from job_auto_apply.contracts import AgentRequest, ToolInvocation
from job_auto_apply.policies import GuardrailViolation, redact, validate_request
from job_auto_apply.runner import AgentRuntime
from job_auto_apply.session_store import SessionStore
from job_auto_apply.tools import default_registry


class PhaseTwoTests(unittest.TestCase):
    def test_request_requires_profile(self):
        with self.assertRaises(GuardrailViolation):
            validate_request(AgentRequest(goal="find jobs", profile_id=""))

    def test_secrets_are_redacted(self):
        self.assertEqual(redact({"api_key": "sk-test", "safe": "value"}), {"api_key": "[REDACTED]", "safe": "value"})

    def test_shadow_mode_blocks_submit_like_tools(self):
        registry = default_registry()
        registry.register(__import__("job_auto_apply.tools", fromlist=["ToolSpec"]).ToolSpec("submit", "submit", "submit", lambda: {}))
        result = registry.execute(ToolInvocation("submit", {}, "req_1"), AgentRequest("apply", "profile_1"))
        self.assertFalse(result.ok)
        self.assertIn("active mode", result.error)

    def test_session_checkpoint_and_event_log(self):
        with tempfile.TemporaryDirectory() as directory:
            store = SessionStore(os.path.join(directory, "sessions.sqlite3"))
            runtime = AgentRuntime(store=store)
            state = runtime.start(AgentRequest("discover", "profile_1"))
            runtime.checkpoint(state, "discovery", "inventory_loaded", {"api_key": "sk-hidden"})
            self.assertEqual(store.get(state.session_id).phase, "discovery")
            events = store.list_events(state.session_id)
            self.assertEqual(len(events), 2)
            self.assertEqual(events[-1]["payload"]["data"]["api_key"], "[REDACTED]")


if __name__ == "__main__":
    unittest.main()
