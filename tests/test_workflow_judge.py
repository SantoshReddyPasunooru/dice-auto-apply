"""Confirmation page is success; staying on the form is not."""
from automation.workflows.judge import is_confirmation


class TestConfirmationJudge:
    def test_confirmation_url_is_success(self):
        assert is_confirmation(
            "https://job-boards.greenhouse.io/embed/job_app/confirmation?for=chime&token=1",
            "Thank you for applying",
            "",
        )

    def test_thanks_copy_is_success_without_confirmation_url(self):
        assert is_confirmation(
            "https://job-boards.greenhouse.io/embed/job_app?for=chime",
            "Application",
            "Thanks for your interest in Chime! Our team will review your submission.",
        )

    def test_application_received_is_success(self):
        assert is_confirmation(
            "https://careers.example.com/done",
            "",
            "We've received your application.",
        )

    def test_form_page_is_not_success(self):
        assert not is_confirmation(
            "https://job-boards.greenhouse.io/embed/job_app?for=chime&token=1",
            "Job Application for Software Engineer",
            "This field is required.",
        )
