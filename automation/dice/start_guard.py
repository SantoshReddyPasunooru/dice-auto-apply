"""Refuse to start a Dice apply run unless a resume and embeddings are ready."""
import json
from pathlib import Path

from automation.dice.relevance import (
    RelevanceScorer,
    RelevanceUnavailable,
    ensure_embeddings_available,
    ollama_embedder,
)
from automation.resume.skills import _read_resume_text
from automation.shared.paths import DATA_DIR

RESUMES_JSON = DATA_DIR / "resumes.json"
START_PREFIX = "Couldn't start Dice Apply — "
NO_RESUME = "add a resume on Setup or Profile, then press Start again."
NO_EMBEDDINGS = (
    "relevance check needs Ollama with nomic-embed-text. "
    "Start Ollama, run: ollama pull nomic-embed-text, then press Start again."
)
read_resume_text = _read_resume_text


class StartBlocked(Exception):
    def __init__(self, reason: str):
        self.reason = reason
        super().__init__(START_PREFIX + reason)


def resume_text_for(email: str) -> str:
    try:
        data = json.loads(RESUMES_JSON.read_text()) if RESUMES_JSON.exists() else {}
    except (OSError, json.JSONDecodeError):
        data = {}
    entry = data.get(email) or {}
    path = Path(str(entry.get("default_resume") or "")).expanduser()
    if not path.is_file():
        return ""
    try:
        return read_resume_text(path).strip()
    except Exception:
        return ""


def prepare_relevance(email: str, target_roles: str = "", embed=ollama_embedder) -> RelevanceScorer:
    text = resume_text_for(email)
    if not text:
        raise StartBlocked(NO_RESUME)
    try:
        ensure_embeddings_available(embed)
        return RelevanceScorer({"resume": text[:4000], "target roles": target_roles or ""}, embed)
    except RelevanceUnavailable as err:
        raise StartBlocked(NO_EMBEDDINGS) from err
