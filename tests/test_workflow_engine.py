"""Shared engine executes compiled steps against a page protocol."""
from automation.workflows.engine import run_steps


class FakePage:
    def __init__(self):
        self.fills = []
        self.clicks = []
        self.uploads = []
        self.checks = []

    def fill(self, role, name, value):
        self.fills.append((role, name, value))

    def click(self, role, name):
        self.clicks.append((role, name))

    def upload(self, name, path):
        self.uploads.append((name, path))

    def check(self, name):
        self.checks.append(name)


class TestRunSteps:
    def test_binds_profile_values_and_runs_ops(self):
        page = FakePage()
        run_steps(
            page,
            [
                {"op": "fill", "role": "textbox", "name": "Email", "value": "profile.email"},
                {"op": "upload", "name": "Resume", "value": "profile.resume_path"},
                {"op": "click", "role": "option", "name": "Yes"},
                {"op": "check", "name": "I consent"},
                {"op": "click", "role": "button", "name": "Submit application"},
            ],
            {"email": "a@b.com", "resume_path": "/tmp/r.docx"},
        )
        assert page.fills == [("textbox", "Email", "a@b.com")]
        assert page.uploads == [("Resume", "/tmp/r.docx")]
        assert page.checks == ["I consent"]
        assert page.clicks[-1] == ("button", "Submit application")
