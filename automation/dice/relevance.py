"""Semantic relevance of a Dice job to the candidate's resume and target roles,
using local Ollama embeddings."""
import math
from typing import Callable, Sequence

EMBED_MODEL = "nomic-embed-text"
JOB_TEXT_CHARS = 1500
# nomic-embed-text is trained with these task prefixes; scores degrade without them.
QUERY_PREFIX = "search_query: "
DOCUMENT_PREFIX = "search_document: "

Embedder = Callable[[Sequence[str]], list[list[float]]]


class RelevanceUnavailable(RuntimeError):
    pass


def ollama_embedder(texts: Sequence[str]) -> list[list[float]]:
    import ollama
    return [list(v) for v in ollama.embed(model=EMBED_MODEL, input=list(texts), truncate=True).embeddings]


def ensure_embeddings_available(embed: Embedder = ollama_embedder) -> None:
    try:
        vectors = embed(["ping"])
        if not vectors or not vectors[0]:
            raise ValueError("empty embedding")
    except Exception as e:
        raise RelevanceUnavailable(
            f"Relevance check needs Ollama running with {EMBED_MODEL} ({e}). "
            f"Start Ollama and run: ollama pull {EMBED_MODEL}"
        ) from e


def cosine(a: Sequence[float], b: Sequence[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return dot / norm if norm else 0.0


class RelevanceScorer:
    def __init__(self, targets: dict[str, str], embed: Embedder = ollama_embedder):
        self._embed = embed
        named = [(name, text.strip()) for name, text in targets.items() if text and text.strip()]
        if not named:
            raise RelevanceUnavailable("Relevance check needs a resume or target roles to compare jobs against.")
        vectors = embed([QUERY_PREFIX + text for _, text in named])
        self._targets = [(name, vector) for (name, _), vector in zip(named, vectors)]

    def score(self, title: str, description: str) -> tuple[float, str]:
        job_text = f"{DOCUMENT_PREFIX}{title}\n{(description or '')[:JOB_TEXT_CHARS]}"
        job_vector = self._embed([job_text])[0]
        return max((cosine(job_vector, vector), name) for name, vector in self._targets)
