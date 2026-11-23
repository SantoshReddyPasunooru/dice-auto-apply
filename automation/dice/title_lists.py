"""Load and learn hard-exclude / hard-include title phrases."""
import json
import re
from pathlib import Path

from automation.shared.job_eligibility import excluded_title_reason, included_title_match
from automation.shared.paths import ROOT

TITLE_LISTS_PATH = ROOT / "docs" / "dice-title-lists.md"
LEARNED_FILE = "title_lists_learned.md"
COUNTS_FILE = "title_lists_skip_counts.json"
PROMOTE_AFTER = 3
_HEADING_RE = re.compile(r"^##\s+hard\s+(exclude|include)\s*$", re.IGNORECASE)
_MULTIWORD_LEVEL_RE = re.compile(
    r"\b(?:early\s+career|new\s+grad(?:uate)?|recent\s+grad(?:uate)?|"
    r"entry[-\s]?level|mid[-\s]?level)\b",
    re.IGNORECASE,
)
_LEVEL_TOKENS = {
    "senior", "sr", "sr.", "staff", "lead", "principal", "junior", "jr", "jr.",
    "intern", "internship", "entry", "mid", "associate",
}
GENERIC_SIGNATURES = {
    "engineer",
    "software engineer",
    "developer",
    "software developer",
    "programmer",
    "analyst",
    "consultant",
}


def title_signature(title: str) -> str:
    text = _MULTIWORD_LEVEL_RE.sub(" ", title or "")
    tokens = []
    for raw in re.split(r"\s+", text.strip()):
        token = raw.strip(".,").lower()
        if token and token not in _LEVEL_TOKENS:
            tokens.append(token)
    return " ".join(tokens)


def load_title_lists(path: Path | None = None) -> dict[str, list[str]]:
    source = Path(path) if path else TITLE_LISTS_PATH
    lists = {"exclude": [], "include": []}
    if not source.exists():
        return lists

    section = None
    for raw in source.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        heading = _HEADING_RE.match(line)
        if heading:
            section = heading.group(1).lower()
            continue
        if section and line.startswith("-"):
            phrase = line[1:].strip()
            if phrase and phrase not in lists[section]:
                lists[section].append(phrase)
    return lists


def merge_title_lists(
    seed: dict[str, list[str]] | None,
    learned: dict[str, list[str]] | None = None,
) -> dict[str, list[str]]:
    seed = seed or {"exclude": [], "include": []}
    learned = learned or {"exclude": [], "include": []}
    exclude: list[str] = []
    for phrase in [*(seed.get("exclude") or []), *(learned.get("exclude") or [])]:
        if phrase and phrase not in exclude:
            exclude.append(phrase)
    include: list[str] = []
    for phrase in seed.get("include") or []:
        if phrase and phrase not in include:
            include.append(phrase)
    return {"exclude": exclude, "include": include}


def record_low_relevance_skip(
    title: str,
    url: str,
    session_dir: Path,
    include_titles: list[str] | None = None,
    exclude_titles: list[str] | None = None,
) -> str | None:
    signature = title_signature(title)
    if not signature or signature in GENERIC_SIGNATURES:
        return None
    if included_title_match(title, include_titles) or included_title_match(signature, include_titles):
        return None
    if excluded_title_reason(title, exclude_titles) or excluded_title_reason(signature, exclude_titles):
        return None

    session_dir = Path(session_dir)
    session_dir.mkdir(parents=True, exist_ok=True)
    counts_path = session_dir / COUNTS_FILE
    learned_path = session_dir / LEARNED_FILE
    counts = json.loads(counts_path.read_text(encoding="utf-8")) if counts_path.exists() else {}
    urls = list(counts.get(signature, []))
    if url and url not in urls:
        urls.append(url)
    counts[signature] = urls
    counts_path.write_text(json.dumps(counts, indent=2) + "\n", encoding="utf-8")

    if len(urls) < PROMOTE_AFTER:
        return None

    learned = load_title_lists(learned_path)
    if signature in learned["exclude"]:
        return None
    learned["exclude"].append(signature)
    _write_learned_exclude(learned_path, learned["exclude"])
    return signature


def _write_learned_exclude(path: Path, phrases: list[str]) -> None:
    lines = ["# Learned hard-exclude titles", "", "## Hard exclude", ""]
    for phrase in phrases:
        lines.append(f"- {phrase}")
    lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")
