"""Propose a unique family slug for a company form."""
from __future__ import annotations

import re

_ABBREV = (
    (re.compile(r"\bsoftware engineer\b", re.I), "swe"),
    (re.compile(r"\binfrastructure\b", re.I), "infra"),
    (re.compile(r"\bintern(?:ship)?\b", re.I), "intern"),
    (re.compile(r"\bcontractor\b", re.I), "contractor"),
    (re.compile(r"\bproduct manager\b", re.I), "pm"),
)


def _slug_from_title(title: str) -> str:
    text = title or "family"
    for pattern, replacement in _ABBREV:
        text = pattern.sub(replacement, text)
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    text = re.sub(r"-{2,}", "-", text)
    return text or "family"


def propose_label(company: str, title: str, fields: list[str], taken: set[str]) -> str:
    del company, fields
    base = _slug_from_title(title)
    if base not in taken:
        return base
    n = 2
    while f"{base}-{n}" in taken:
        n += 1
    return f"{base}-{n}"
