from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Evidence:
    profile_id: str
    message_id: str
    thread_id: str
    location: str
    rule_version: str = "1"


@dataclass(frozen=True)
class FieldValue:
    value: str
    confidence: float
    state: str
    evidence: tuple[Evidence, ...]


@dataclass(frozen=True)
class RecruiterRecord:
    profile_id: str
    recruiter_id: str
    fields: dict[str, FieldValue]
    conflicts: dict[str, tuple[FieldValue, ...]] = field(default_factory=dict)
