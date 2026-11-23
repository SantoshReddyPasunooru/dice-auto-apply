"""Playbook markdown is generated from job + applicant, not snapshot refs."""
from automation.workflows.playbook import render_playbook


JOB = {
    "job_url": "https://job-boards.greenhouse.io/embed/job_app?for=chime&token=1",
    "company": "Chime",
    "job_title": "Software Engineer, Infrastructure",
}
APPLICANT = {
    "first_name": "Santosh",
    "last_name": "Reddy",
    "email": "santosh@example.com",
    "phone": "7047268793",
    "linkedin_url": "https://www.linkedin.com/in/santoshreddypa/",
    "resume_path": "/tmp/SANTOSHREDDYP_RESUME.docx",
}


class TestRenderPlaybook:
    def test_includes_url_name_resume_and_steps(self):
        text = render_playbook(JOB, APPLICANT)
        assert JOB["job_url"] in text
        assert "Santosh" in text
        assert "santosh@example.com" in text
        assert APPLICANT["resume_path"] in text
        assert "submit" in text.lower()
        assert "e135" not in text
