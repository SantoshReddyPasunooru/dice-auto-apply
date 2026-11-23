"""
Unit tests for job_eligibility.early_career_rejection_reason.
Covers: None/empty inputs, level filtering, years-experience filtering,
        interaction between level filter and years filter.
"""
import sys
import pathlib
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from automation.shared.job_eligibility import (
    allowed_required_years,
    dice_rejection_reason,
    early_career_rejection_reason,
    excluded_word_reason,
)


class TestNoneAndEmptyInputs:
    def test_none_title_returns_none(self):
        assert early_career_rejection_reason(None) is None

    def test_empty_title_returns_none(self):
        assert early_career_rejection_reason("") is None

    def test_none_description_is_safe(self):
        # description is optional; explicit None should not crash
        result = early_career_rejection_reason("Software Engineer", None)
        assert result is None

    def test_empty_description_is_safe(self):
        assert early_career_rejection_reason("Software Engineer", "") is None


class TestLevelFiltering:
    def test_senior_is_not_a_title_level_filter(self):
        assert early_career_rejection_reason(
            "Senior Software Engineer", allowed_levels=[]
        ) is None

    def test_junior_is_not_a_title_level_filter(self):
        assert early_career_rejection_reason(
            "Junior Forward Deployed Engineer", allowed_levels=[]
        ) is None

    def test_staff_blocked_when_not_selected(self):
        reason = early_career_rejection_reason("Staff Engineer", allowed_levels=[])
        assert reason == "staff level not selected"

    def test_lead_blocked_when_not_selected(self):
        reason = early_career_rejection_reason("Lead React Developer", allowed_levels=[])
        assert reason == "lead level not selected"

    def test_architect_blocked_when_not_selected(self):
        reason = early_career_rejection_reason(
            "AI Architect - Retail Domain", allowed_levels=["staff"]
        )
        assert reason == "architect level not selected"

    def test_principal_is_not_a_title_level_filter(self):
        assert early_career_rejection_reason(
            "Principal AI/ML Engineer", allowed_levels=[]
        ) is None

    def test_staff_allowed_when_selected(self):
        assert early_career_rejection_reason(
            "Staff Engineer", allowed_levels=["staff"]
        ) is None

    def test_architect_allowed_when_selected(self):
        assert early_career_rejection_reason(
            "AI Architect", allowed_levels=["architect"]
        ) is None

    def test_no_level_filter_allows_staff(self):
        assert early_career_rejection_reason(
            "Staff Engineer", allowed_levels=None
        ) is None

    def test_title_with_no_level_keyword_passes(self):
        assert early_career_rejection_reason(
            "Software Engineer", allowed_levels=[]
        ) is None


class TestAllowedRequiredYears:
    def test_four_year_resume_may_apply_to_six(self):
        assert allowed_required_years(4) == 6

    def test_six_year_requirement_passes_for_four_year_resume(self):
        reason = early_career_rejection_reason(
            "Software Engineer",
            "Minimum 6 years of experience required.",
            max_required_years=allowed_required_years(4),
        )
        assert reason is None

    def test_seven_year_requirement_still_blocked(self):
        reason = early_career_rejection_reason(
            "Software Engineer",
            "Minimum 7 years of experience required.",
            max_required_years=allowed_required_years(4),
        )
        assert reason is not None
        assert "7" in reason


class TestYearsFiltering:
    def test_blocks_when_years_exceed_max(self):
        desc = "Minimum 6 years of experience required."
        reason = early_career_rejection_reason("Software Engineer", desc, max_required_years=4)
        assert reason is not None
        assert "6" in reason

    def test_passes_when_years_below_max(self):
        desc = "At least 2 years of experience preferred."
        reason = early_career_rejection_reason("Software Engineer", desc, max_required_years=4)
        assert reason is None

    def test_years_at_exact_max_passes(self):
        desc = "Requires 4 years of experience."
        reason = early_career_rejection_reason("Software Engineer", desc, max_required_years=4)
        assert reason is None

    def test_years_without_experience_context_ignored(self):
        # "5 years" without context words like "required/minimum" should be ignored
        desc = "The product has been on the market for 5 years."
        reason = early_career_rejection_reason("Software Engineer", desc, max_required_years=4)
        assert reason is None

    def test_range_uses_max_of_range(self):
        # "3-7 years" → max is 7; should be blocked when max_required_years=4
        desc = "3-7 years of professional experience required."
        reason = early_career_rejection_reason("Software Engineer", desc, max_required_years=4)
        assert reason is not None
        assert "7" in reason

    def test_years_in_title_plus_years_in_desc(self):
        desc = "10 years experience minimum."
        reason = early_career_rejection_reason(
            "Senior Software Engineer", desc,
            max_required_years=4, allowed_levels=[],
        )
        assert reason is not None
        assert "10" in reason


class TestNoLevelFilterYearsOnly:
    def test_no_level_filter_still_checks_years(self):
        # allowed_levels=None skips level check but still applies years check
        desc = "Minimum 8 years of experience required."
        reason = early_career_rejection_reason(
            "Staff Engineer", desc, max_required_years=4, allowed_levels=None
        )
        assert reason is not None
        assert "8" in reason

    def test_no_level_filter_passes_low_years(self):
        desc = "1-2 years of experience required."
        reason = early_career_rejection_reason(
            "Staff Engineer", desc, max_required_years=4, allowed_levels=None
        )
        assert reason is None


class TestExcludeWords:
    def test_whole_word_in_title(self):
        assert excluded_word_reason("Senior iOS Engineer", ["ios", "pega"]) == "excluded: ios"

    def test_ignores_partial_word(self):
        assert excluded_word_reason("GenAI Engineer", ["ai"]) is None

    def test_description_match_is_case_insensitive(self):
        assert excluded_word_reason("Engineer\nMust know PEGA", ["pega"]) == "excluded: pega"

    def test_empty_list_never_excludes(self):
        assert excluded_word_reason("iOS Engineer", []) is None


class TestDiceRejectionOrder:
    def test_exclude_wins_before_level(self):
        reason = dice_rejection_reason(
            "Senior iOS Engineer",
            exclude_words=["ios"],
            allowed_levels=["entry"],
        )
        assert reason == "excluded: ios"

    def test_clearance_wins_before_years(self):
        reason = dice_rejection_reason(
            "Software Engineer",
            "Must hold an active TS/SCI clearance. 10 years of experience required.",
            allowed_levels=None,
            max_required_years=4,
        )
        assert reason == "requires security clearance"
