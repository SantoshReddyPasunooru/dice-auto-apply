from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Mapping
from uuid import uuid4

from .contracts import (
    AuditEvent,
    CustomerProfile,
    GmailErrorCategory,
    GmailMessage,
    GmailOperationError,
    ReplyDraft,
    SendAttempt,
    normalize_email,
    require_text,
    utc_now,
)
from .provider import GmailProvider, ProviderFailure


READ_SCOPE = "gmail.readonly"
MODIFY_SCOPE = "gmail.modify"
SEND_SCOPE = "gmail.send"


class GmailAdapter:
    def __init__(self, provider: GmailProvider):
        self._provider = provider
        self._drafts: dict[tuple[str, str], ReplyDraft] = {}
        self._sends: dict[tuple[str, str], SendAttempt] = {}
        self._audits: dict[tuple[str, str], AuditEvent] = {}

    def list_messages(self, profile: CustomerProfile, query: str) -> list[GmailMessage]:
        self._verify_profile(profile, {READ_SCOPE})
        query = require_text(query, "query")
        try:
            raw_messages = self._provider.list_messages(query)
        except Exception as error:
            raise self._map_provider_error(error) from error
        return [self._message_from_provider(profile, raw) for raw in raw_messages]

    def create_draft(
        self,
        profile: CustomerProfile,
        thread_id: str,
        to_email: str,
        subject: str,
        body: str,
        idempotency_key: str,
    ) -> ReplyDraft:
        self._verify_profile(profile, {MODIFY_SCOPE})
        thread_id = require_text(thread_id, "thread_id")
        to_email = normalize_email(to_email, "to_email")
        subject = require_text(subject, "subject")
        body = require_text(body, "body")
        idempotency_key = require_text(idempotency_key, "idempotency_key")
        cache_key = (profile.profile_id, idempotency_key)
        if cache_key in self._drafts:
            return self._drafts[cache_key]
        payload = {
            "thread_id": thread_id,
            "to_email": to_email,
            "subject": subject,
            "body": body,
        }
        try:
            result = self._provider.create_draft(payload)
        except Exception as error:
            raise self._map_provider_error(error) from error
        draft = ReplyDraft(
            profile_id=profile.profile_id,
            draft_id=require_text(str(result.get("draft_id", "")), "draft_id"),
            thread_id=thread_id,
            to_email=to_email,
            subject=subject,
            body=body,
            idempotency_key=idempotency_key,
        )
        self._drafts[cache_key] = draft
        return draft

    def send_message(
        self,
        profile: CustomerProfile,
        draft: ReplyDraft,
        idempotency_key: str,
        approved: bool = False,
    ) -> SendAttempt:
        self._verify_profile(profile, {SEND_SCOPE})
        if draft.profile_id != profile.profile_id:
            raise GmailOperationError(
                GmailErrorCategory.VALIDATION,
                "draft belongs to a different customer profile",
            )
        idempotency_key = require_text(idempotency_key, "idempotency_key")
        if not approved:
            raise GmailOperationError(
                GmailErrorCategory.VALIDATION,
                "explicit approval is required before sending",
            )
        cache_key = (profile.profile_id, idempotency_key)
        if cache_key in self._sends:
            return self._sends[cache_key]
        payload = {
            "thread_id": draft.thread_id,
            "to_email": draft.to_email,
            "subject": draft.subject,
            "body": draft.body,
        }
        try:
            result = self._provider.send_message(payload)
        except Exception as error:
            raise self._map_provider_error(error) from error
        attempt = SendAttempt(
            profile_id=profile.profile_id,
            attempt_id=uuid4().hex,
            message_id=require_text(str(result.get("message_id", "")), "message_id"),
            thread_id=draft.thread_id,
            to_email=draft.to_email,
            status="sent",
            idempotency_key=idempotency_key,
        )
        self._sends[cache_key] = attempt
        return attempt

    def record_audit(
        self,
        profile: CustomerProfile,
        action: str,
        object_id: str,
        outcome: str,
        idempotency_key: str,
        details: Mapping[str, Any] | None = None,
    ) -> AuditEvent:
        idempotency_key = require_text(idempotency_key, "idempotency_key")
        cache_key = (profile.profile_id, idempotency_key)
        if cache_key in self._audits:
            return self._audits[cache_key]
        safe_details = self._redact_details(details or {})
        event = AuditEvent(
            profile_id=profile.profile_id,
            event_id=uuid4().hex,
            action=action,
            object_id=object_id,
            outcome=outcome,
            details=safe_details,
        )
        self._audits[cache_key] = event
        return event

    def _verify_profile(self, profile: CustomerProfile, required_scopes: set[str]) -> None:
        missing_scopes = required_scopes.difference(profile.granted_scopes)
        if missing_scopes:
            raise GmailOperationError(
                GmailErrorCategory.AUTHORIZATION,
                f"missing Gmail permissions: {', '.join(sorted(missing_scopes))}",
            )
        try:
            provider_profile = self._provider.get_profile()
        except Exception as error:
            raise self._map_provider_error(error) from error
        actual_email = provider_profile.get("email_address")
        if not actual_email:
            raise GmailOperationError(
                GmailErrorCategory.AUTHORIZATION,
                "Gmail did not return the authenticated account",
            )
        if normalize_email(str(actual_email), "authenticated_email") != profile.gmail_address:
            raise GmailOperationError(
                GmailErrorCategory.ACCOUNT_MISMATCH,
                "authenticated Gmail account does not match the customer profile",
            )

    def _message_from_provider(self, profile: CustomerProfile, raw: Mapping[str, Any]) -> GmailMessage:
        try:
            received_at = raw.get("received_at")
            if isinstance(received_at, str):
                received_at = datetime.fromisoformat(received_at)
            if not isinstance(received_at, datetime):
                received_at = utc_now()
            if received_at.tzinfo is None:
                received_at = received_at.replace(tzinfo=timezone.utc)
            return GmailMessage(
                profile_id=profile.profile_id,
                message_id=str(raw.get("message_id", "")),
                thread_id=str(raw.get("thread_id", "")),
                sender_email=str(raw.get("sender_email", "")),
                recipient_emails=tuple(raw.get("recipient_emails", ())),
                subject=str(raw.get("subject", "")),
                received_at=received_at,
                label_ids=tuple(raw.get("label_ids", ())),
                body_reference=raw.get("body_reference"),
            )
        except (TypeError, ValueError) as error:
            raise GmailOperationError(
                GmailErrorCategory.VALIDATION,
                f"Gmail message failed validation: {error}",
            ) from error

    def _map_provider_error(self, error: Exception) -> GmailOperationError:
        if isinstance(error, ProviderFailure):
            try:
                category = GmailErrorCategory(error.category)
            except ValueError:
                category = GmailErrorCategory.PERMANENT_PROVIDER
            return GmailOperationError(category, str(error))
        return GmailOperationError(
            GmailErrorCategory.TRANSIENT_PROVIDER,
            "Gmail provider request failed temporarily",
        )

    def _redact_details(self, details: Mapping[str, Any]) -> dict[str, Any]:
        sensitive_names = {"body", "message_body", "token", "access_token", "refresh_token", "secret"}
        redacted: dict[str, Any] = {}
        for key, value in details.items():
            if key.lower() in sensitive_names:
                redacted[key] = "[REDACTED]"
            elif isinstance(value, Mapping):
                redacted[key] = self._redact_details(value)
            else:
                redacted[key] = value
        return redacted
