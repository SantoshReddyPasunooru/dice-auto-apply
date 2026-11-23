"""Successful session actions compile to profile-bound steps."""
from automation.workflows.compile import compile_steps


APPLICANT = {
    "first_name": "Santosh",
    "email": "santosh@example.com",
    "resume_path": "/tmp/SANTOSHREDDYP_RESUME.docx",
}


class TestCompileSteps:
    def test_replaces_literals_with_profile_bindings(self):
        steps = compile_steps(
            [
                {"op": "fill", "role": "textbox", "name": "First Name", "value": "Santosh"},
                {"op": "fill", "role": "textbox", "name": "Email", "value": "santosh@example.com"},
                {"op": "upload", "name": "Resume", "value": "/tmp/SANTOSHREDDYP_RESUME.docx"},
                {"op": "click", "role": "button", "name": "Submit application"},
            ],
            APPLICANT,
        )
        assert steps[0]["value"] == "profile.first_name"
        assert steps[1]["value"] == "profile.email"
        assert steps[2]["value"] == "profile.resume_path"
        assert steps[3]["op"] == "click"
        assert "Santosh" not in str(steps)

    def test_leaves_unknown_literals(self):
        steps = compile_steps(
            [{"op": "fill", "name": "How did you hear", "value": "linkedin"}],
            APPLICANT,
        )
        assert steps[0]["value"] == "linkedin"
