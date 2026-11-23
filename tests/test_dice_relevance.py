import pytest

from automation.dice.relevance import (
    RelevanceScorer,
    RelevanceUnavailable,
    cosine,
    ensure_embeddings_available,
)
from automation.dice.search import build_search_url, normalize_posted_date, split_queries
from automation.shared.job_eligibility import clearance_rejection_reason


class TestClearance:
    @pytest.mark.parametrize("text", [
        "Must hold an active TS/SCI clearance with polygraph.",
        "Top Secret clearance required",
        "Candidates must have a current Secret clearance.",
        "Ability to obtain a Public Trust",
        "Active security clearance is mandatory for this role.",
    ])
    def test_requires_clearance(self, text):
        assert clearance_rejection_reason(text) == "requires security clearance"

    @pytest.mark.parametrize("text", [
        "No clearance required.",
        "Security clearance is not required for this position.",
        "We keep customer secrets safe with encryption.",
        "Python, LangChain, RAG pipelines on AWS.",
        "",
    ])
    def test_no_clearance_needed(self, text):
        assert clearance_rejection_reason(text) is None


class TestSearch:
    def test_split_queries_trims_and_dedupes(self):
        assert split_queries(" gen ai, LLM engineer ,,gen ai ") == ["gen ai", "LLM engineer"]

    def test_split_queries_empty_falls_back(self):
        assert split_queries("  ", fallback="gen ai") == ["gen ai"]

    def test_url_with_all_filters(self):
        url = build_search_url("llm engineer", easy_apply=True, posted_date="ONE", work_types=["remote", "hybrid"])
        assert url == ("https://www.dice.com/jobs?q=llm+engineer&pageSize=20&filters.easyApply=true"
                       "&filters.postedDate=ONE&filters.workplaceTypes=Remote%7CHybrid")

    def test_all_work_types_means_no_filter(self):
        url = build_search_url("gen ai", easy_apply=False, posted_date="", work_types=["remote", "hybrid", "onsite"])
        assert url == "https://www.dice.com/jobs?q=gen+ai&pageSize=20"

    def test_onsite_label(self):
        assert build_search_url("ai", True, "", ["onsite"]).endswith("&filters.workplaceTypes=On-Site")

    def test_any_time_normalizes_to_empty(self):
        assert normalize_posted_date("") == ""
        assert normalize_posted_date("ANY") == ""
        assert normalize_posted_date(None, fallback="ONE") == "ONE"
        assert normalize_posted_date("seven") == "SEVEN"


def fake_embedder(vectors):
    calls = []

    def embed(texts):
        calls.append(list(texts))
        return [vectors[next(key for key in vectors if key in text)] for text in texts]

    embed.calls = calls
    return embed


class TestScorer:
    def test_cosine(self):
        assert cosine([1, 0], [1, 0]) == pytest.approx(1.0)
        assert cosine([1, 0], [0, 1]) == pytest.approx(0.0)
        assert cosine([0, 0], [1, 0]) == 0.0

    def test_best_target_wins(self):
        embed = fake_embedder({
            "RESUME": [1.0, 0.0, 0.0],
            "ROLES": [0.0, 1.0, 0.0],
            "LLM job": [0.0, 0.9, 0.1],
            "iOS job": [0.1, 0.0, 1.0],
        })
        scorer = RelevanceScorer({"resume": "RESUME text", "target roles": "ROLES text"}, embed)

        score, target = scorer.score("LLM job", "build RAG")
        assert target == "target roles"
        assert score > 0.9

        low, _ = scorer.score("iOS job", "swift")
        assert low < 0.2

    def test_targets_embedded_once_and_prefixed(self):
        embed = fake_embedder({"RESUME": [1.0, 0.0], "LLM job": [1.0, 0.0]})
        scorer = RelevanceScorer({"resume": "RESUME text", "target roles": ""}, embed)
        scorer.score("LLM job", "x" * 5000)
        scorer.score("LLM job", "y")

        assert embed.calls[0] == ["search_query: RESUME text"]
        assert len(embed.calls) == 3
        job_text = embed.calls[1][0]
        assert job_text.startswith("search_document: LLM job\n")
        assert len(job_text) < 1700

    def test_needs_at_least_one_target(self):
        with pytest.raises(RelevanceUnavailable):
            RelevanceScorer({"resume": "", "target roles": "  "}, fake_embedder({}))


class TestAvailability:
    def test_ok_when_embed_works(self):
        ensure_embeddings_available(lambda texts: [[0.1, 0.2]])

    def test_raises_with_fix_when_embed_fails(self):
        def broken(texts):
            raise ConnectionError("connection refused")

        with pytest.raises(RelevanceUnavailable) as err:
            ensure_embeddings_available(broken)
        assert "ollama pull nomic-embed-text" in str(err.value)
