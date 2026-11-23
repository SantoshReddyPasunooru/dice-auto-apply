from datetime import datetime, timezone

import pytest

from gmail_ops.adapter import MODIFY_SCOPE, READ_SCOPE, SEND_SCOPE, GmailAdapter
from gmail_ops.contracts import CustomerProfile, GmailErrorCategory, GmailOperationError
from gmail_ops.provider import ProviderFailure


class FakeGmailProvider:
    def __init__(self, email_address="alex@example.test"):
        self.email_address = email_address
        self.messages = []
        self.drafts = []
        self.sent = []
        self.failure = None

    def get_profile(self):
        self._raise_if_needed()
        return {"email_address": self.email_address}

    def list_messages(self, query):
        self._raise_if_needed()
        return self.messages

    def create_draft(self, payload):
        self._raise_if_needed()
        self.drafts.append(payload)
        return {"draft_id": f"draft-{len(self.drafts)}"}

    def send_message(self, payload):
        self._raise_if_needed()
        self.sent.append(payload)
        return {"message_id": f"message-{len(self.sent)}"}

    def _raise_if_needed(self):
        if self.failure:
            failure = self.failure
            self.failure = None
            raise failure


def profile(profile_id="customer-a", email="alex@example.test", scopes=None):
    return CustomerProfile(
        profile_id=profile_id,
        gmail_address=email,
        granted_scopes=frozenset(scopes or {READ_SCOPE, MODIFY_SCOPE, SEND_SCOPE}),
    )


def test_profile_context_is_required():
    with pytest.raises(ValueError, match="profile_id is required"):
        CustomerProfile(profile_id="", gmail_address="alex@example.test")


def test_authenticated_account_must_match_profile():
    provider = FakeGmailProvider(email_address="other@example.test")
    adapter = GmailAdapter(provider)

    with pytest.raises(GmailOperationError) as error:
        adapter.list_messages(profile(), "in:inbox")

    assert error.value.category is GmailErrorCategory.ACCOUNT_MISMATCH
    assert provider.messages == []


def test_missing_permission_is_rejected_before_provider_operation():
    provider = FakeGmailProvider()
    adapter = GmailAdapter(provider)
    read_only_profile = profile(scopes={READ_SCOPE})

    with pytest.raises(GmailOperationError) as error:
        adapter.create_draft(read_only_profile, "thread-1", "recruiter@example.test", "Hello", "Body", "draft-1")

    assert error.value.category is GmailErrorCategory.AUTHORIZATION
    assert provider.drafts == []


def test_message_identifiers_and_profile_are_preserved():
    provider = FakeGmailProvider()
    provider.messages = [
        {
            "message_id": "message-1",
            "thread_id": "thread-1",
            "sender_email": "recruiter@example.test",
            "recipient_emails": ["alex@example.test"],
            "subject": "Role",
            "received_at": datetime(2026, 10, 28, tzinfo=timezone.utc).isoformat(),
            "label_ids": ["INBOX"],
            "body_reference": "body-ref-1",
        }
    ]
    message = GmailAdapter(provider).list_messages(profile(), "in:inbox")[0]

    assert message.profile_id == "customer-a"
    assert message.message_id == "message-1"
    assert message.thread_id == "thread-1"
    assert message.body_reference == "body-ref-1"


def test_duplicate_draft_request_is_idempotent():
    provider = FakeGmailProvider()
    adapter = GmailAdapter(provider)
    customer = profile()

    first = adapter.create_draft(customer, "thread-1", "recruiter@example.test", "Hello", "Body", "same-key")
    second = adapter.create_draft(customer, "thread-1", "recruiter@example.test", "Hello", "Body", "same-key")

    assert first == second
    assert len(provider.drafts) == 1


def test_send_requires_explicit_approval_and_is_idempotent():
    provider = FakeGmailProvider()
    adapter = GmailAdapter(provider)
    customer = profile()
    draft = adapter.create_draft(customer, "thread-1", "recruiter@example.test", "Hello", "Body", "draft-key")

    with pytest.raises(GmailOperationError, match="explicit approval"):
        adapter.send_message(customer, draft, "send-key")

    first = adapter.send_message(customer, draft, "send-key", approved=True)
    second = adapter.send_message(customer, draft, "send-key", approved=True)

    assert first == second
    assert len(provider.sent) == 1


def test_draft_cannot_cross_customer_profiles():
    provider = FakeGmailProvider()
    adapter = GmailAdapter(provider)
    customer_a = profile()
    customer_b = profile(profile_id="customer-b", email="blair@example.test")
    draft = adapter.create_draft(customer_a, "thread-1", "recruiter@example.test", "Hello", "Body", "draft-key")

    with pytest.raises(GmailOperationError) as error:
        adapter.send_message(customer_b, draft, "send-key", approved=True)

    assert error.value.category is GmailErrorCategory.ACCOUNT_MISMATCH
    assert provider.sent == []


def test_provider_failures_are_classified_and_retryable_only_when_temporary():
    provider = FakeGmailProvider()
    adapter = GmailAdapter(provider)
    customer = profile()
    provider.failure = ProviderFailure("rate_limit", "slow down")

    with pytest.raises(GmailOperationError) as error:
        adapter.list_messages(customer, "in:inbox")

    assert error.value.category is GmailErrorCategory.RATE_LIMIT
    assert error.value.retryable is True

    provider.failure = ProviderFailure("permanent_provider", "invalid request")
    with pytest.raises(GmailOperationError) as error:
        adapter.list_messages(customer, "in:inbox")

    assert error.value.category is GmailErrorCategory.PERMANENT_PROVIDER
    assert error.value.retryable is False


def test_audit_details_redact_secrets_and_message_content():
    adapter = GmailAdapter(FakeGmailProvider())
    event = adapter.record_audit(
        profile(),
        "draft_created",
        "draft-1",
        "success",
        "audit-key",
        {
            "body": "private message",
            "access_token": "secret-token",
            "nested": {"refresh_token": "refresh-secret"},
            "message_id": "message-1",
        },
    )

    assert event.details == {
        "body": "[REDACTED]",
        "access_token": "[REDACTED]",
        "nested": {"refresh_token": "[REDACTED]"},
        "message_id": "message-1",
    }


def test_malformed_provider_message_becomes_validation_error():
    provider = FakeGmailProvider()
    provider.messages = [{"message_id": "message-1", "thread_id": "thread-1"}]

    with pytest.raises(GmailOperationError) as error:
        GmailAdapter(provider).list_messages(profile(), "in:inbox")

    assert error.value.category is GmailErrorCategory.VALIDATION
