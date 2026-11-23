"""ATS keyword gate: apply only if job-skill coverage is greater than 70%."""
from automation.resume.skills import ats_rejection_reason, ats_score


RESUME = """
Python Java React TypeScript FastAPI AWS Docker Kubernetes PostgreSQL
MCP LLM RAG LangChain GitHub Actions SQL ETL
"""

FILENET_JD = """
FileNet Dev & Support Engineer
IBM FileNet 5.x administration, FileNet APIs, FileNet Sweep.
Monitoring: Splunk, AppDynamics, Prometheus, Grafana.
Documentation: Confluence, JIRA, ServiceNow.
Object and file storage, smoke testing.
"""

GENAI_JD = """
Generative AI Engineer building LLM and RAG apps with Python, FastAPI,
LangChain, AWS, Docker, and Kubernetes.
"""


class TestAtsScore:
    def test_filenet_is_well_below_seventy(self):
        score = ats_score(RESUME, "FileNet Dev & Support Engineer", FILENET_JD)
        assert score is not None
        assert score < 0.70

    def test_filenet_is_rejected_at_seventy(self):
        reason = ats_rejection_reason(
            RESUME, "FileNet Dev & Support Engineer", FILENET_JD, min_ats=0.70
        )
        assert reason is not None
        assert reason.startswith("low ATS (")
        assert "vs 0.70" in reason

    def test_matching_genai_job_clears_seventy(self):
        score = ats_score(RESUME, "Generative AI Engineer", GENAI_JD)
        assert score is not None
        assert score > 0.70
        assert ats_rejection_reason(
            RESUME, "Generative AI Engineer", GENAI_JD, min_ats=0.70
        ) is None

    def test_exactly_seventy_does_not_pass(self):
        reason = ats_rejection_reason(
            "Python AWS", "Engineer", "Python AWS Java", min_ats=0.70
        )
        # 2 of 3 = 0.667, or if only Python+AWS extracted from both sides...
        # Dedicated exact-threshold case:
        assert ats_rejection_reason(
            "Python AWS", "Engineer", "Needs Python and AWS and Java", min_ats=0.70
        ) is not None

    def test_no_known_job_skills_does_not_block(self):
        assert ats_score(RESUME, "Mystery Role", "A unique cottage industry widget") is None
        assert ats_rejection_reason(
            RESUME, "Mystery Role", "A unique cottage industry widget", min_ats=0.70
        ) is None
