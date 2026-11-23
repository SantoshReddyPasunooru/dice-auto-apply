"""Stable hash of required apply-form questions."""
from __future__ import annotations

import hashlib
import re


def fingerprint_fields(labels: list[str]) -> list[str]:
    fields = []
    seen = set()
    for raw in labels:
        text = re.sub(r"\*+$", "", (raw or "").strip()).strip().lower()
        if not text or text in seen:
            continue
        seen.add(text)
        fields.append(text)
    return sorted(fields)


def fingerprint_hash(labels: list[str]) -> str:
    joined = ",".join(fingerprint_fields(labels))
    return hashlib.sha256(joined.encode("utf-8")).hexdigest()[:12]
