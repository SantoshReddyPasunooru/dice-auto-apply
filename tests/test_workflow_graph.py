"""Explore, replay, and HITL resume for a company form family."""
from pathlib import Path

from automation.workflows.family import find_family, save_family
from automation.workflows.fingerprint import fingerprint_hash
from automation.workflows.graph import resume_graph, run_graph


SWE_LABELS = ["First Name*", "Email*", "Resume*"]
INTERN_LABELS = SWE_LABELS + ["Graduation Date*"]


class FakeActor:
    def __init__(self, labels, result="confirm", mismatch_labels=None):
        self.labels = labels
        self.result = result
        self.mismatch_labels = mismatch_labels
        self.opens = []
        self.applies = []
        self.replays = []

    def open(self, url, headed):
        self.opens.append({"url": url, "headed": headed})
        return {"url": url, "title": "Apply", "body": "", "labels": self.labels}

    def apply(self, playbook, headed):
        self.applies.append({"playbook": playbook, "headed": headed})
        if self.result == "confirm":
            return {
                "url": "https://example.com/confirmation",
                "title": "Thank you for applying",
                "body": "Thanks for your interest",
                "labels": self.labels,
                "actions": [
                    {"op": "fill", "role": "textbox", "name": "Email", "value": "a@b.com"},
                    {"op": "click", "role": "button", "name": "Submit application"},
                ],
                "screenshot": "/tmp/ok.png",
                "error": "",
            }
        return {
            "url": "https://example.com/apply",
            "title": "Job Application",
            "body": "This field is required.",
            "labels": self.labels,
            "actions": [],
            "screenshot": "/tmp/err.png",
            "error": "This field is required.",
        }

    def replay(self, steps, applicant, headed):
        self.replays.append({"steps": steps, "headed": headed, "email": applicant.get("email")})
        if self.mismatch_labels:
            return {
                "url": "https://example.com/apply",
                "title": "Job Application",
                "body": "This field is required.",
                "labels": self.mismatch_labels,
                "actions": [],
                "screenshot": "/tmp/mismatch.png",
                "error": "form fingerprint changed",
            }
        if self.result == "confirm":
            return {
                "url": "https://example.com/confirmation",
                "title": "Thank you for applying",
                "body": "Thanks for your interest",
                "labels": self.labels,
                "actions": [],
                "screenshot": "/tmp/ok.png",
                "error": "",
            }
        return {
            "url": "https://example.com/apply",
            "title": "Job Application",
            "body": "This field is required.",
            "labels": self.labels,
            "actions": [],
            "screenshot": "/tmp/err.png",
            "error": "This field is required.",
        }


def _state(tmp_path: Path, resume_path="/tmp/r.docx"):
    return {
        "thread_id": "chime:1:1:1",
        "company": "Chime",
        "root": tmp_path,
        "job": {
            "id": 1,
            "job_url": "https://example.com/job",
            "job_title": "Software Engineer, Infrastructure",
            "company": "Chime",
        },
        "applicant": {
            "first_name": "Ada",
            "email": "a@b.com",
            "resume_path": resume_path,
        },
    }


class TestRunGraph:
    def test_missing_resume_fails_without_opening_browser(self, tmp_path: Path):
        actor = FakeActor(SWE_LABELS)
        result = run_graph(_state(tmp_path, resume_path=""), actor)
        assert result["status"] == "failed"
        assert result["error"]
        assert actor.opens == []

    def test_missing_url_fails_without_opening_browser(self, tmp_path: Path):
        actor = FakeActor(SWE_LABELS)
        state = _state(tmp_path)
        state["job"]["job_url"] = ""
        result = run_graph(state, actor)
        assert result["status"] == "failed"
        assert actor.opens == []

    def test_unknown_form_explores_headed_and_saves_family(self, tmp_path: Path):
        actor = FakeActor(SWE_LABELS, result="confirm")
        result = run_graph(_state(tmp_path), actor)
        assert result["status"] == "applied"
        assert result["family_label"] == "swe-infra"
        assert actor.opens[0]["headed"] is True
        assert actor.applies[0]["headed"] is True
        assert find_family(tmp_path, "Chime", fingerprint_hash(SWE_LABELS))["label"] == "swe-infra"

    def test_failed_explore_pauses_with_playbook_and_screenshot(self, tmp_path: Path):
        actor = FakeActor(SWE_LABELS, result="fail")
        result = run_graph(_state(tmp_path), actor)
        assert result["status"] == "paused"
        assert "This field is required" in result["error"]
        assert result["screenshot_path"] == "/tmp/err.png"
        assert "a@b.com" in result["playbook"]
        assert find_family(tmp_path, "Chime", fingerprint_hash(SWE_LABELS)) is None

    def test_resume_after_playbook_edit_applies_and_saves_family(self, tmp_path: Path):
        actor = FakeActor(SWE_LABELS, result="fail")
        paused = run_graph(_state(tmp_path), actor)
        actor.result = "confirm"
        resumed = resume_graph({**_state(tmp_path), "playbook": paused["playbook"] + "\n5. retry submit\n"}, actor)
        assert resumed["status"] == "applied"
        assert find_family(tmp_path, "Chime", fingerprint_hash(SWE_LABELS)) is not None
        assert actor.applies[-1]["headed"] is True

    def test_known_family_replays_headless(self, tmp_path: Path):
        save_family(
            tmp_path, "Chime", "swe-infra", fingerprint_hash(SWE_LABELS),
            SWE_LABELS, "# old", [{"op": "click", "role": "button", "name": "Submit application"}],
            "Software Engineer, Infrastructure",
        )
        actor = FakeActor(SWE_LABELS, result="confirm")
        result = run_graph(_state(tmp_path), actor)
        assert result["status"] == "applied"
        assert result["family_label"] == "swe-infra"
        assert actor.replays
        assert actor.replays[0]["headed"] is False
        assert actor.applies == []

    def test_fingerprint_mismatch_does_not_overwrite_old_family(self, tmp_path: Path):
        save_family(
            tmp_path, "Chime", "swe-infra", fingerprint_hash(SWE_LABELS),
            SWE_LABELS, "# old", [{"op": "click", "name": "Submit"}], "SE",
        )
        actor = FakeActor(INTERN_LABELS, result="confirm")
        result = run_graph(_state(tmp_path), actor)
        assert result["status"] == "applied"
        assert result["family_label"] != "swe-infra"
        old = find_family(tmp_path, "Chime", fingerprint_hash(SWE_LABELS))
        new = find_family(tmp_path, "Chime", fingerprint_hash(INTERN_LABELS))
        assert old["playbook"] == "# old"
        assert new is not None
        assert new["label"] != old["label"]
