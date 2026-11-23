"""Tests for cli_actor — CliActor open/apply/replay and ARIA helpers."""
from __future__ import annotations

import subprocess
from unittest.mock import call, patch

import pytest

from automation.workflows.cli_actor import (
    CliActor,
    _CliPage,
    _extract_labels,
    _find_control,
    _parse_playbook,
)


# ── fixtures / helpers ────────────────────────────────────────────────────────

def _result(stdout: str = "", returncode: int = 0) -> subprocess.CompletedProcess:
    r = subprocess.CompletedProcess([], returncode)
    r.stdout = stdout
    r.stderr = ""
    return r


FORM_TREE = """\
Page URL: https://example.com/apply
Page Title: Apply Now

- textbox "First Name" [ref=e1]
- textbox "Last Name" [ref=e2]
- textbox "Email" [ref=e3]
- combobox "Country" [ref=e4]
- checkbox "I agree to terms" [ref=e5]
- button "Attach" [ref=e6]
- button "Submit application" [ref=e7]
"""

CONFIRM_TREE = """\
Page URL: https://example.com/confirmation
Page Title: Thank you for applying
"""

EMPTY_TREE = "Page URL: https://example.com\nPage Title: Loading...\n"


# ── _extract_labels ───────────────────────────────────────────────────────────

class TestExtractLabels:
    def test_returns_textbox_combobox_checkbox(self):
        labels = _extract_labels(FORM_TREE)
        assert "First Name" in labels
        assert "Email" in labels
        assert "Country" in labels
        assert "I agree to terms" in labels

    def test_excludes_buttons(self):
        labels = _extract_labels(FORM_TREE)
        assert "Submit application" not in labels
        assert "Attach" not in labels

    def test_empty_tree_returns_empty_list(self):
        assert _extract_labels("") == []


# ── _find_control ─────────────────────────────────────────────────────────────

class TestFindControl:
    def test_exact_label_match(self):
        ctrl = _find_control(FORM_TREE, "Email")
        assert ctrl is not None
        assert ctrl["ref"] == "e3"
        assert ctrl["role"] == "textbox"

    def test_case_insensitive(self):
        assert _find_control(FORM_TREE, "email") is not None
        assert _find_control(FORM_TREE, "EMAIL") is not None

    def test_strips_trailing_asterisk(self):
        assert _find_control(FORM_TREE, "Email*") is not None

    def test_role_filter_matching(self):
        ctrl = _find_control(FORM_TREE, "Country", role="combobox")
        assert ctrl is not None

    def test_role_filter_rejects_wrong_role(self):
        assert _find_control(FORM_TREE, "Country", role="textbox") is None

    def test_button_lookup(self):
        ctrl = _find_control(FORM_TREE, "Submit application", role="button")
        assert ctrl is not None
        assert ctrl["ref"] == "e7"

    def test_returns_none_for_unknown_label(self):
        assert _find_control(FORM_TREE, "Nonexistent Field XYZ") is None


# ── _parse_playbook ───────────────────────────────────────────────────────────

class TestParsePlaybook:
    def test_two_part_line(self):
        rows = _parse_playbook("First Name - Santosh\nEmail - s@x.com")
        assert rows[0] == {"label": "First Name", "value": "Santosh", "action": "fill"}
        assert rows[1]["value"] == "s@x.com"

    def test_three_part_fill(self):
        rows = _parse_playbook("Email - fill - s@x.com")
        assert rows[0]["label"] == "Email"
        assert rows[0]["value"] == "s@x.com"
        assert rows[0]["action"] == "fill"

    def test_attach_action(self):
        rows = _parse_playbook("Resume - attach - /tmp/r.pdf")
        assert rows[0]["action"] == "attach"
        assert rows[0]["value"] == "/tmp/r.pdf"

    def test_check_action(self):
        rows = _parse_playbook("I agree - check - true")
        assert rows[0]["action"] == "check"

    def test_select_action(self):
        rows = _parse_playbook("Country - select - United States")
        assert rows[0]["action"] == "select"

    def test_skips_numbered_step_lines(self):
        rows = _parse_playbook("1. Open the URL - https://x.com\nEmail - s@x.com")
        assert len(rows) == 1
        assert rows[0]["label"] == "Email"

    def test_skips_headings(self):
        rows = _parse_playbook("# Apply: Engineer\nEmail - s@x.com")
        assert len(rows) == 1

    def test_skips_profile_template_placeholders(self):
        rows = _parse_playbook("Email - {{profile.email}}\nFirst Name - Santosh")
        assert len(rows) == 1
        assert rows[0]["label"] == "First Name"

    def test_skips_hitl_placeholder(self):
        rows = _parse_playbook("Visa Status - {{hitl}}")
        assert rows == []

    def test_skips_open_url_line(self):
        rows = _parse_playbook("Open the URL - https://example.com")
        assert rows == []

    def test_strips_asterisk_from_label(self):
        rows = _parse_playbook("Email* - s@x.com")
        assert rows[0]["label"] == "Email"

    def test_empty_and_none_playbook(self):
        assert _parse_playbook("") == []
        assert _parse_playbook(None) == []

    def test_full_playbook(self):
        pb = (
            "# Apply: SWE at Acme\n"
            "1. Open the URL - https://acme.com/apply\n"
            "2. Fill these fields\n"
            "First Name* - Santosh\n"
            "Last Name* - Reddy\n"
            "Email* - s@x.com\n"
            "Resume - attach - /tmp/r.pdf\n"
            "LinkedIn Profile - https://linkedin.com/in/s\n"
            "3. Submit\n"
        )
        rows = _parse_playbook(pb)
        labels = [r["label"] for r in rows]
        assert "First Name" in labels
        assert "Email" in labels
        assert "Resume" in labels
        assert "LinkedIn Profile" in labels
        # Numbered lines and headings excluded
        assert all(r["label"] not in ("Open the URL", "Fill these fields") for r in rows)


# ── CliActor.open ─────────────────────────────────────────────────────────────

class TestCliActorOpen:
    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_open_headed_returns_labels(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        actor = CliActor(session="t-open-1")
        result = actor.open("https://example.com/apply", headed=True)
        assert result["url"] == "https://example.com/apply"
        assert "Email" in result["labels"]
        assert "First Name" in result["labels"]

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_open_passes_headed_flag(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        CliActor(session="t-open-2").open("https://x.com", headed=True)
        first_cmd = mock_run.call_args_list[0][0][0]
        assert "open" in first_cmd
        assert "--headed" in first_cmd

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_open_headless_omits_headed_flag(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        CliActor(session="t-open-3").open("https://x.com", headed=False)
        first_cmd = mock_run.call_args_list[0][0][0]
        assert "--headed" not in first_cmd

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_open_passes_session_prefix(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        CliActor(session="my-session").open("https://x.com")
        first_cmd = mock_run.call_args_list[0][0][0]
        assert "-s=my-session" in first_cmd


# ── CliActor.apply ────────────────────────────────────────────────────────────

APPLY_PLAYBOOK = (
    "# Apply: SWE at Acme\n"
    "1. Open the URL - https://example.com\n"
    "First Name - Santosh\n"
    "Email - s@x.com\n"
    "Resume - attach - /tmp/r.pdf\n"
)


class TestCliActorApply:
    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_apply_records_fill_actions(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        result = CliActor(session="t-apply-1").apply(APPLY_PLAYBOOK)
        ops = [a["op"] for a in result["actions"]]
        assert "fill" in ops

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_apply_records_upload_action_for_attach(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        result = CliActor(session="t-apply-2").apply(APPLY_PLAYBOOK)
        upload_actions = [a for a in result["actions"] if a["op"] == "upload"]
        assert upload_actions
        assert upload_actions[0]["value"] == "/tmp/r.pdf"

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_apply_records_correct_fill_value(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        result = CliActor(session="t-apply-3").apply(APPLY_PLAYBOOK)
        fill_first = [a for a in result["actions"] if a.get("name") == "First Name"]
        assert fill_first
        assert fill_first[0]["value"] == "Santosh"

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_apply_issues_fill_command_with_ref(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        CliActor(session="t-apply-4").apply(APPLY_PLAYBOOK)
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        fill_cmds = [c for c in all_cmds if "fill" in c]
        # Should have "fill e3 s@x.com" (Email ref is e3)
        assert any("e3" in c and "s@x.com" in c for c in fill_cmds)

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_apply_skips_fields_not_in_aria_tree(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        result = CliActor(session="t-apply-5").apply("NonExistentField - SomeValue\n")
        fill_actions = [a for a in result["actions"] if a.get("op") == "fill"]
        assert fill_actions == []

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_apply_clicks_submit_button(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        CliActor(session="t-apply-6").apply(APPLY_PLAYBOOK)
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        # e7 is the Submit application button ref
        click_submit = [c for c in all_cmds if "click" in c and "e7" in c]
        assert click_submit

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_apply_returns_url_and_title_from_final_snapshot(self, mock_run, mock_sleep):
        # Return confirm tree for the last snapshot call
        call_count = [0]
        def side_effect(cmd, **kw):
            call_count[0] += 1
            # Last snapshot call (after sleep(1)) returns confirm page
            if call_count[0] > 5:
                return _result(CONFIRM_TREE)
            return _result(FORM_TREE)
        mock_run.side_effect = side_effect
        result = CliActor(session="t-apply-7").apply(APPLY_PLAYBOOK)
        assert "url" in result
        assert "title" in result


# ── CliActor.replay ───────────────────────────────────────────────────────────

COMPILED_STEPS = [
    {"op": "fill", "role": "textbox", "name": "Email", "value": "profile.email"},
    {"op": "fill", "role": "textbox", "name": "First Name", "value": "profile.first_name"},
    {"op": "click", "role": "button", "name": "Submit application"},
]


class TestCliActorReplay:
    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_replay_substitutes_profile_email(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        CliActor(session="t-replay-1").replay(COMPILED_STEPS, {"email": "student@x.com"})
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        fill_cmds = [c for c in all_cmds if "fill" in c]
        assert any("student@x.com" in c for c in fill_cmds), (
            "Expected fill command with resolved email value"
        )

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_replay_substitutes_first_name(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        CliActor(session="t-replay-2").replay(
            COMPILED_STEPS, {"email": "s@x.com", "first_name": "Ada"}
        )
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        fill_cmds = [c for c in all_cmds if "fill" in c]
        assert any("Ada" in c for c in fill_cmds)

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_replay_returns_empty_actions_list(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        result = CliActor(session="t-replay-3").replay(COMPILED_STEPS, {"email": "s@x.com"})
        assert result["actions"] == []

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_replay_captures_engine_error(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        bad_steps = [{"op": "explode", "name": "Test"}]
        result = CliActor(session="t-replay-err").replay(bad_steps, {})
        assert result["error"]  # engine raises ValueError for unknown op

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_replay_returns_url_and_labels(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        result = CliActor(session="t-replay-4").replay(COMPILED_STEPS, {"email": "s@x.com"})
        assert "url" in result
        assert "labels" in result


# ── _CliPage ──────────────────────────────────────────────────────────────────

class TestCliPage:
    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_fill_issues_fill_ref_value(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        _CliPage("t-page-1").fill("textbox", "Email", "test@x.com")
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        # Email is ref=e3 in FORM_TREE
        assert any("fill" in c and "e3" in c and "test@x.com" in c for c in all_cmds)

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_fill_skips_unknown_field(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        _CliPage("t-page-2").fill("textbox", "Unknown XYZ", "val")
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        fill_cmds = [c for c in all_cmds if "fill" in c]
        assert fill_cmds == []

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_check_issues_check_ref(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        _CliPage("t-page-3").check("I agree to terms")
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        # "I agree to terms" is ref=e5
        assert any("check" in c and "e5" in c for c in all_cmds)

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_upload_clicks_attach_then_uploads_file(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        _CliPage("t-page-4").upload("Resume", "/tmp/r.pdf")
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        # Should click Attach button (e6) then upload
        click_attach = [c for c in all_cmds if "click" in c and "e6" in c]
        upload_cmds = [c for c in all_cmds if "upload" in c and "/tmp/r.pdf" in c]
        assert click_attach, "Should click Attach button"
        assert upload_cmds, "Should issue upload command"

    @patch("automation.workflows.cli_actor.time.sleep")
    @patch("automation.workflows.cli_actor.subprocess.run")
    def test_click_issues_click_ref(self, mock_run, mock_sleep):
        mock_run.return_value = _result(FORM_TREE)
        _CliPage("t-page-5").click("button", "Submit application")
        all_cmds = [c[0][0] for c in mock_run.call_args_list]
        # Submit application is ref=e7
        assert any("click" in c and "e7" in c for c in all_cmds)
