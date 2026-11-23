"""Dice search URLs for one or more keyword phrases."""
from urllib.parse import quote, quote_plus

WORK_TYPE_LABELS = {"remote": "Remote", "hybrid": "Hybrid", "onsite": "On-Site"}


def normalize_posted_date(value, fallback: str = "ONE") -> str:
    if value is None:
        return fallback
    text = str(value).strip().upper()
    return "" if text in ("", "ANY", "ALL") else text


def split_queries(text: str, fallback: str = "") -> list[str]:
    seen, queries = set(), []
    for part in (text or "").split(","):
        phrase = part.strip()
        if phrase and phrase.lower() not in seen:
            seen.add(phrase.lower())
            queries.append(phrase)
    return queries or ([fallback] if fallback else [])


def build_search_url(query: str, easy_apply: bool, posted_date: str, work_types: list[str] | None) -> str:
    url = f"https://www.dice.com/jobs?q={quote_plus(query)}&pageSize=20"
    if easy_apply:
        url += "&filters.easyApply=true"
    if posted_date:
        url += f"&filters.postedDate={posted_date}"
    labels = [WORK_TYPE_LABELS[t] for t in (work_types or []) if t in WORK_TYPE_LABELS]
    if labels and len(set(labels)) < len(WORK_TYPE_LABELS):
        url += f"&filters.workplaceTypes={quote('|'.join(labels))}"
    return url
