from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Mapping


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def require_text(value: str, field_name: str) -> str:
    normalized = value.strip()
    if not normalized:
        raise ValueError(f"{field_name} is required")
    return normalized


def normalize_email(value: str, field_name: str = "email") -> str:
    normalized = require_text(value, field_name).lower()
    if "@" not in normalized or normalized.startswith("@") or normalized.endswith("@"):
        raise ValueError(f"{field_name} must be a valid email address")
    return normalized


class GmailErrorCategory(str, Enum):
    AUTHORIZATION = "authorization"
    ACCOUNT_MISMATCH = "account_mismatch"
    RATE_LIMIT = "rate_limit"
    TRANSIENT_PROVIDER = "transient_provider"
    PERMANENT_PROVIDER = "permanent_provider"
    VALIDATION = "validation"


class GmailOperationError(Exception):
    def __init__(self, category: GmailErrorCategory, message: str):
        super().__init__(message)
        self.category = category
        self.retryable = category in {
            GmailErrorCategory.RATE_LIMIT,
            GmailErrorCategory.TRANSIENT_PROVIDER,
        }


@dataclass(frozen=True)
class CustomerProfile:
    profile_id: str
    gmail_address: str
    display_name: str = ""
    granted_scopes: frozenset[str] = field(default_factory=frozenset)

    def __post_init__(self) -> None:
        object.__setattr__(self, "profile_id", require_text(self.profile_id, "profile_id"))
        object.__setattr__(self, "gmail_address", normalize_email(self.gmail_address, "gmail_address"))


@dataclass(frozen=True)
class GmailMessage:
    profile_id: str
    message_id: str
    thread_id: str
    sender_email: str
    recipient_emails: tuple[str, ...]
    subject: str
    received_at: datetime
    label_ids: tuple[str, ...] = ()
    body_reference: str | None = None

    def __post_init__(self) -> None:
        object.__setattr__(self, "profile_id", require_text(self.profile_id, "profile_id"))
        object.__setattr__(self, "message_id", require_text(self.message_id, "message_id"))
        object.__setattr__(self, "thread_id", require_text(self.thread_id, "thread_id"))
        object.__setattr__(self, "sender_email", normalize_email(self.sender_email, "sender_email"))
        object.__setattr__(
            self,
            "recipient_emails",
            tuple(normalize_email(address, "recipient_email") for address in self.recipient_emails),
        )


@dataclass(frozen=True)
class Conversation:
    profile_id: str
    thread_id: str
    participant_emails: tuple[str, ...]
    latest_message_id: str | None = None
    status: str = "open"

    def __post_init__(self) -> None:
        object.__setattr__(self, "profile_id", require_text(self.profile_id, "profile_id"))
        object.__setattr__(self, "thread_id", require_text(self.thread_id, "thread_id"))
        object.__setattr__(
            self,
            "participant_emails",
            tuple(normalize_email(address, "participant_email") for address in self.participant_emails),
        )


@dataclass(frozen=True)
class RecruiterEvidence:
    profile_id: str
    source_message_id: str
    field_name: str
    confidence: float

    def __post_init__(self) -> None:
        object.__setattr__(self, "profile_id", require_text(self.profile_id, "profile_id"))
        object.__setattr__(self, "source_message_id", require_text(self.source_message_id, "source_message_id"))
        object.__setattr__(self, "field_name", require_text(self.field_name, "field_name"))
        if not 0 <= self.confidence <= 1:
            raise ValueError("confidence must be between 0 and 1")


@dataclass(frozen=True)
class Recruiter:
    profile_id: str
    recruiter_id: str
    name: str | None = None
    email: str | None = None
    phone: str | None = None
    company: str | None = None
    role: str | None = None
    evidence: tuple[RecruiterEvidence, ...] = ()

    def __post_init__(self) -> None:
        object.__setattr__(self, "profile_id", require_text(self.profile_id, "profile_id"))
        object.__setattr__(self, "recruiter_id", require_text(self.recruiter_id, "recruiter_id"))
        if self.email:
            object.__setattr__(self, "email", normalize_email(self.email))
        if any(item.profile_id != self.profile_id for item in self.evidence):
            raise ValueError("recruiter evidence must belong to the same profile")


@dataclass(frozen=True)
class ReplyDraft:
    profile_id: str
    draft_id: str
    thread_id: str
    to_email: str
    subject: str
    body: str
    approval_state: str = "pending"
    idempotency_key: str = ""

    def __post_init__(self) -> None:
        object.__setattr__(self, "profile_id", require_text(self.profile_id, "profile_id"))
        object.__setattr__(self, "draft_id", require_text(self.draft_id, "draft_id"))
        object.__setattr__(self, "thread_id", require_text(self.thread_id, "thread_id"))
        object.__setattr__(self, "to_email", normalize_email(self.to_email, "to_email"))
        object.__setattr__(self, "idempotency_key", require_text(self.idempotency_key, "idempotency_key"))


@dataclass(frozen=True)
class SendAttempt:
    profile_id: str
    attempt_id: str
    message_id: str
    thread_id: str
    to_email: str
    status: str
    idempotency_key: str
    attempted_at: datetime = field(default_factory=utc_now)

    def __post_init__(self) -> None:
        object.__setattr__(self, "profile_id", require_text(self.profile_id, "profile_id"))
        object.__setattr__(self, "attempt_id", require_text(self.attempt_id, "attempt_id"))
        object.__setattr__(self, "message_id", require_text(self.message_id, "message_id"))
        object.__setattr__(self, "thread_id", require_text(self.thread_id, "thread_id"))
        object.__setattr__(self, "to_email", normalize_email(self.to_email, "to_email"))
        object.__setattr__(self, "idempotency_key", require_text(self.idempotency_key, "idempotency_key"))


@dataclass(frozen=True)
class AuditEvent:
    profile_id: str
    event_id: str
    action: str
    object_id: str
    outcome: str
    details: Mapping[str, Any] = field(default_factory=dict)
    occurred_at: datetime = field(default_factory=utc_now)

    def __post_init__(self) -> None:
        for field_name in ("profile_id", "event_id", "action", "object_id", "outcome"):
            object.__setattr__(self, field_name, require_text(getattr(self, field_name), field_name))
