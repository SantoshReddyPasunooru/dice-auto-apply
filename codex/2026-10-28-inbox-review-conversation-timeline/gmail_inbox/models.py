from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Generic, Literal, TypeVar


class ProviderError(Exception):
    """Safe provider failure. Never include response bodies or credentials in message."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code
        self.retryable = code in {"rate_limit", "transient"}


@dataclass(frozen=True)
class Classification:
    category: str
    reason: str
    source_message_id: str
    rule_version: str = "1"


@dataclass(frozen=True)
class InboxMessage:
    profile_id: str
    message_id: str
    thread_id: str
    sender: str
    recipients: tuple[str, ...]
    subject: str
    received_at: datetime
    direction: Literal["incoming", "outgoing"]
    label_ids: tuple[str, ...]
    excerpt: str
    classification: Classification


@dataclass(frozen=True)
class Change:
    kind: Literal["upsert", "delete"]
    message_id: str
    message: InboxMessage | None = None


T = TypeVar("T")


@dataclass(frozen=True)
class Page(Generic[T]):
    items: tuple[T, ...]
    next_page: str | None = None


@dataclass(frozen=True)
class SyncStatus:
    profile_id: str
    cursor: str | None
    last_success_at: datetime | None
    status: str
    problem_code: str | None
    history_gap: bool
