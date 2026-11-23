"""Title include/exclude gate: hard exclude skips, include only unlocks the title gate."""
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent.parent))
from automation.dice.title_lists import (
    TITLE_LISTS_PATH,
    load_title_lists,
    merge_title_lists,
    record_low_relevance_skip,
    title_signature,
)
from automation.shared.job_eligibility import excluded_title_reason, included_title_match


EXCLUDE = ["servicenow", "pega", "sap", "salesforce"]
INCLUDE = [
    "forward deployed engineer",
    "forward deployment engineer",
    "applied scientist",
    "gen ai engineer",
]


class TestExcludedTitle:
    def test_servicenow_title_is_excluded(self):
        reason = excluded_title_reason(
            "ServiceNow Scoped / Custom Application Developer", EXCLUDE
        )
        assert reason == "excluded title: servicenow"

    def test_salesforce_is_excluded(self):
        assert excluded_title_reason("Salesforce Developer", EXCLUDE) == "excluded title: salesforce"

    def test_sap_does_not_match_inside_whatsapp(self):
        assert excluded_title_reason("WhatsApp Engineer", EXCLUDE) is None

    def test_description_cannot_save_excluded_title(self):
        reason = excluded_title_reason("ServiceNow Developer", EXCLUDE)
        assert reason == "excluded title: servicenow"

    def test_cpp_title_is_not_on_exclude_list(self):
        assert excluded_title_reason("C++ Programmer", EXCLUDE) is None

    def test_empty_list_never_excludes(self):
        assert excluded_title_reason("ServiceNow Developer", []) is None

    def test_match_is_case_insensitive(self):
        assert excluded_title_reason("SERVICENOW ADMIN", EXCLUDE) == "excluded title: servicenow"


class TestIncludedTitle:
    def test_forward_deployed_engineer_matches(self):
        assert included_title_match("Forward Deployed Engineer", INCLUDE) == "forward deployed engineer"

    def test_senior_forward_deployed_engineer_matches(self):
        assert included_title_match(
            "Senior Forward Deployed Engineer", INCLUDE
        ) == "forward deployed engineer"

    def test_include_does_not_exclude(self):
        assert excluded_title_reason("Forward Deployed Engineer", EXCLUDE) is None

    def test_python_developer_is_neither_list(self):
        assert excluded_title_reason("Python Developer", EXCLUDE) is None
        assert included_title_match("Python Developer", INCLUDE) is None

    def test_empty_list_never_includes(self):
        assert included_title_match("Forward Deployed Engineer", []) is None


class TestLoadTitleListsDoc:
    def test_parses_exclude_and_include_sections(self, tmp_path):
        path = tmp_path / "lists.md"
        path.write_text(
            "# Dice title lists\n\n"
            "## Hard exclude\n\n- servicenow\n- pega\n\n"
            "## Hard include\n\n- forward deployed engineer\n- applied scientist\n",
            encoding="utf-8",
        )
        lists = load_title_lists(path)
        assert lists["exclude"] == ["servicenow", "pega"]
        assert lists["include"] == ["forward deployed engineer", "applied scientist"]

    def test_missing_file_returns_empty_lists(self, tmp_path):
        lists = load_title_lists(tmp_path / "missing.md")
        assert lists == {"exclude": [], "include": []}

    def test_repo_doc_is_the_source_of_truth(self):
        assert TITLE_LISTS_PATH.name == "dice-title-lists.md"
        lists = load_title_lists()
        assert "servicenow" in lists["exclude"]
        assert "workday" in lists["exclude"]
        assert "forward deployed engineer" in lists["include"]
        assert "machine learning engineer" in lists["include"]


class TestTitleSignature:
    def test_strips_senior_and_lowercases(self):
        assert title_signature("Senior C++ Programmer") == "c++ programmer"

    def test_strips_sr_abbreviation(self):
        assert title_signature("Sr. iOS Engineer") == "ios engineer"


class TestLowRelevanceLearner:
    def test_promotes_after_three_unique_urls(self, tmp_path):
        include = ["forward deployed engineer"]
        assert record_low_relevance_skip("C++ Programmer", "u1", tmp_path, include) is None
        assert record_low_relevance_skip("Senior C++ Programmer", "u2", tmp_path, include) is None
        learned = record_low_relevance_skip("C++ Programmer", "u3", tmp_path, include)
        assert learned == "c++ programmer"
        lists = load_title_lists(tmp_path / "title_lists_learned.md")
        assert "c++ programmer" in lists["exclude"]

    def test_same_url_does_not_count_twice(self, tmp_path):
        assert record_low_relevance_skip("C++ Programmer", "u1", tmp_path, []) is None
        assert record_low_relevance_skip("C++ Programmer", "u1", tmp_path, []) is None
        assert record_low_relevance_skip("C++ Programmer", "u1", tmp_path, []) is None

    def test_generic_software_engineer_never_promotes(self, tmp_path):
        for idx in range(5):
            assert record_low_relevance_skip(
                "Senior Software Engineer", f"u{idx}", tmp_path, []
            ) is None

    def test_include_lock_never_promotes(self, tmp_path):
        include = ["forward deployed engineer"]
        for idx in range(5):
            assert record_low_relevance_skip(
                "Senior Forward Deployed Engineer", f"u{idx}", tmp_path, include
            ) is None

    def test_merge_keeps_include_and_adds_learned_exclude(self):
        merged = merge_title_lists(
            {"exclude": ["servicenow"], "include": ["forward deployed engineer"]},
            {"exclude": ["c++ programmer"], "include": []},
        )
        assert merged["exclude"] == ["servicenow", "c++ programmer"]
        assert merged["include"] == ["forward deployed engineer"]
