import json

import pytest

from automation.dice.relevance import RelevanceUnavailable
from automation.dice.start_guard import START_PREFIX, StartBlocked, prepare_relevance, resume_text_for


def test_start_blocked_message_is_dashboard_ready():
    err = StartBlocked("add a resume on Setup or Profile, then press Start again.")
    assert str(err).startswith(START_PREFIX)
    assert "Traceback" not in str(err)


def test_resume_text_reads_default_resume(tmp_path, monkeypatch):
    resume = tmp_path / "me.pdf"
    resume.write_bytes(b"%PDF-1.4")
    resumes = tmp_path / "resumes.json"
    resumes.write_text(json.dumps({"a@x.com": {"default_resume": str(resume)}}))
    monkeypatch.setattr("automation.dice.start_guard.RESUMES_JSON", resumes)
    monkeypatch.setattr("automation.dice.start_guard.read_resume_text", lambda path: "Python GenAI RAG")
    assert "GenAI" in resume_text_for("a@x.com")


def test_prepare_requires_resume(tmp_path, monkeypatch):
    resumes = tmp_path / "resumes.json"
    resumes.write_text("{}")
    monkeypatch.setattr("automation.dice.start_guard.RESUMES_JSON", resumes)
    with pytest.raises(StartBlocked) as err:
        prepare_relevance("missing@x.com", "", embed=lambda texts: [[1.0]])
    assert "add a resume" in str(err.value)
    assert str(err.value).startswith(START_PREFIX)


def test_prepare_requires_embeddings_even_with_resume(tmp_path, monkeypatch):
    resume = tmp_path / "me.docx"
    resume.write_text("x")
    resumes = tmp_path / "resumes.json"
    resumes.write_text(json.dumps({"a@x.com": {"default_resume": str(resume)}}))
    monkeypatch.setattr("automation.dice.start_guard.RESUMES_JSON", resumes)
    monkeypatch.setattr("automation.dice.start_guard.read_resume_text", lambda path: "Python")

    def broken(texts):
        raise RelevanceUnavailable("offline")

    with pytest.raises(StartBlocked) as err:
        prepare_relevance("a@x.com", "GenAI engineer", embed=broken)
    assert "nomic-embed-text" in str(err.value)
    assert "ollama pull" in str(err.value)


def test_prepare_returns_scorer(tmp_path, monkeypatch):
    resume = tmp_path / "me.docx"
    resume.write_text("x")
    resumes = tmp_path / "resumes.json"
    resumes.write_text(json.dumps({"a@x.com": {"default_resume": str(resume)}}))
    monkeypatch.setattr("automation.dice.start_guard.RESUMES_JSON", resumes)
    monkeypatch.setattr("automation.dice.start_guard.read_resume_text", lambda path: "RESUME text")

    from tests.test_dice_relevance import fake_embedder
    embed = fake_embedder({"ping": [1.0, 0.0], "RESUME": [1.0, 0.0], "job": [1.0, 0.0]})
    scorer = prepare_relevance("a@x.com", "", embed=embed)
    score, target = scorer.score("job", "desc")
    assert target == "resume"
    assert score > 0.9
