import json
from datetime import datetime

from automation.dice.job_details import (
    DETAILS_FILE,
    append_application,
    details_from_page_data,
    work_type_from,
)


class TestWorkType:
    def test_badge_wins_over_description_location(self):
        assert work_type_from("On-site", "", "Louisville, KY (Remote)") == "Onsite"

    def test_hybrid_badge(self):
        assert work_type_from("Hybrid", "", "Austin, TX") == "Hybrid"

    def test_remote_badge(self):
        assert work_type_from("Remote", "TELECOMMUTE", "") == "Remote"

    def test_telecommute_without_badge(self):
        assert work_type_from("", "TELECOMMUTE", "") == "Remote"

    def test_falls_back_to_location_text(self):
        assert work_type_from("", "", "Dallas, TX - Hybrid") == "Hybrid"

    def test_unknown_when_nothing_matches(self):
        assert work_type_from("", "", "Dallas, TX") == "Unknown"


class TestDetailsFromPageData:
    def test_onsite_job_with_address(self):
        details = details_from_page_data({
            "company": "Nam Info Inc",
            "address": "Louisville, KY, US",
            "header_location": "Louisville, KY, US",
            "badge": "On-site",
            "location_type": "",
        })
        assert details == {"company": "Nam Info Inc", "location": "Louisville, KY, US", "work_type": "Onsite"}

    def test_remote_job_without_address(self):
        details = details_from_page_data({"company": "ThinkNorth LLC", "badge": "Remote", "location_type": "TELECOMMUTE"})
        assert details == {"company": "ThinkNorth LLC", "location": "Remote", "work_type": "Remote"}

    def test_header_location_used_when_no_address(self):
        details = details_from_page_data({"header_location": "Austin, TX, US", "badge": "Hybrid"})
        assert details["location"] == "Austin, TX, US"

    def test_missing_data(self):
        assert details_from_page_data(None) == {"company": "", "location": "", "work_type": "Unknown"}


class TestAppendApplication:
    def test_writes_one_json_line_per_application(self, tmp_path):
        append_application(tmp_path, {"company": "Acme", "role": "AI Engineer", "recruiter_email": "", "email_sent": False})
        append_application(tmp_path, {"company": "Beta", "role": "ML Engineer", "recruiter_email": "hr@beta.com", "email_sent": True})

        lines = (tmp_path / DETAILS_FILE).read_text().splitlines()
        assert len(lines) == 2
        first, second = (json.loads(line) for line in lines)
        assert first["company"] == "Acme"
        assert second["recruiter_email"] == "hr@beta.com"
        assert second["email_sent"] is True
        assert datetime.fromisoformat(first["applied_at"]).tzinfo is not None
