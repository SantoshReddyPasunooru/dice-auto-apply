from __future__ import annotations

from datetime import datetime, timezone

import pytest

from gmail_profiles.lifecycle import GmailProfile, ProfileState
from gmail_inbox import Change, InboxService, Page, ProviderError, SQLiteInboxStore
from gmail_inbox.classify import classify


def raw(message_id="m1", thread_id="t1", subject="Interview schedule", sender="recruiter@example.test",
        timestamp=1000, snippet="Can we schedule an interview?", labels=()):
    return {
        "id": message_id, "threadId": thread_id, "internalDate": str(timestamp * 1000),
        "labelIds": list(labels), "snippet": snippet,
        "payload": {"headers": [
            {"name": "From", "value": sender},
            {"name": "To", "value": "client@example.test"},
            {"name": "Subject", "value": subject},
        ]},
    }


class Profiles:
    def __init__(self, *profiles):
        self.rows = {profile.profile_id: profile for profile in profiles}

    def get(self, profile_id):
        return self.rows[profile_id]


class FakeProvider:
    def __init__(self, account="client@example.test", messages=None):
        self.account = account
        self.docs = messages or {"m1": raw()}
        self.initial_ids = list(self.docs)
        self.history_id = "100"
        self.history = []
        self.expired = False
        self.transient = 0
        self.calls = 0
        self.fail_on_message = None

    def get_account(self):
        self.calls += 1
        return self.account

    def current_history_id(self):
        return self.history_id

    def list_initial(self, page_token, limit):
        start = int(page_token or 0)
        end = start + limit
        return Page(tuple(self.initial_ids[start:end]), str(end) if end < len(self.initial_ids) else None)

    def list_history(self, cursor, page_token, limit):
        self.calls += 1
        if self.expired:
            raise ProviderError("history_expired")
        if self.transient:
            self.transient -= 1
            raise ProviderError("rate_limit")
        start = int(page_token or 0)
        end = start + limit
        return Page(tuple(self.history[start:end]), str(end) if end < len(self.history) else None)

    def get_message(self, message_id):
        if self.fail_on_message == message_id:
            raise ProviderError("transient")
        if message_id not in self.docs:
            raise ProviderError("message_missing")
        return self.docs[message_id]


def setup(providers=None, *, page_size=2, max_attempts=2, initial_limit=20):
    providers = providers or {"a": FakeProvider()}
    profiles = Profiles(*(GmailProfile(
        profile_id=key, gmail_address=provider.account, state=ProfileState.AUTHORIZED,
        granted_scopes=frozenset({"gmail.readonly"}),
    ) for key, provider in providers.items()))
    store = SQLiteInboxStore(":memory:")
    waits = []
    service = InboxService(profiles, providers.__getitem__, store, page_size=page_size,
                           initial_limit=initial_limit, max_attempts=max_attempts, sleep=waits.append)
    return service, profiles, store, waits


def test_two_profiles_with_colliding_gmail_ids_are_isolated():
    providers = {"a": FakeProvider("client@example.test"),
                 "b": FakeProvider("other@example.test", {"m1": raw(subject="Your offer letter", sender="team@example.test", snippet="")})}
    service, _, store, _ = setup(providers)
    service.sync("a")
    service.sync("b")
    assert service.review("a", allowed_profile_ids={"a"})["conversations"][0]["messages"][0]["category"] == "interview"
    assert service.review("b", allowed_profile_ids={"b"})["conversations"][0]["messages"][0]["category"] == "offer"
    with pytest.raises(PermissionError):
        service.review("b", allowed_profile_ids={"a"})
    store.delete_profile("a")
    assert len(store.messages("b")) == 1


def test_initial_and_incremental_pages_replay_without_duplicates():
    docs = {f"m{i}": raw(f"m{i}", "t1", timestamp=1000 + i) for i in range(3)}
    provider = FakeProvider(messages=docs)
    service, _, store, _ = setup({"a": provider}, page_size=1)
    service.sync("a")
    assert len(store.messages("a")) == 3
    provider.docs["m4"] = raw("m4", "t1", "New recruiter role", timestamp=2000, snippet="")
    provider.docs["m2"]["labelIds"] = ["STARRED"]
    provider.history = [Change("upsert", "m4"), Change("upsert", "m2"), Change("delete", "m1")]
    provider.history_id = "105"
    service.sync("a")
    first = service.review("a", allowed_profile_ids={"a"})
    service.sync("a")
    second = service.review("a", allowed_profile_ids={"a"})
    assert first["conversations"] == second["conversations"]
    rows = store.messages("a")
    assert [row["message_id"] for row in rows] == ["m0", "m2", "m4"]
    assert next(row for row in rows if row["message_id"] == "m2")["label_ids"] == ("STARRED",)
    assert store.status("a").cursor == "105"


def test_failed_history_page_preserves_bookmark_then_retry_succeeds():
    provider = FakeProvider()
    service, _, store, _ = setup({"a": provider}, page_size=1, max_attempts=1)
    service.sync("a")
    provider.docs["m2"] = raw("m2", timestamp=2000)
    provider.history = [Change("upsert", "m2"), Change("upsert", "m1")]
    provider.history_id = "101"
    provider.fail_on_message = "m1"
    with pytest.raises(ProviderError):
        service.sync("a")
    assert store.status("a").cursor == "100"
    assert len(store.messages("a")) == 1
    provider.fail_on_message = None
    service.sync("a")
    assert len(store.messages("a")) == 2


def test_store_failure_rolls_back_messages_and_cursor():
    service, _, store, _ = setup()
    service.sync("a")
    from gmail_inbox.models import Classification, InboxMessage
    message = InboxMessage("a", "m2", "t1", "person@example.test", (), "Hello",
                           datetime.now(timezone.utc), "incoming", (), "", Classification("uncertain", "No signal", "m2"))
    with pytest.raises(ValueError):
        store.apply("a", [Change("upsert", "m2", message), Change("upsert", "bad", message)], "200")
    assert store.status("a").cursor == "100"
    assert len(store.messages("a")) == 1


def test_expired_history_rebaseline_reconciles_confirmed_deletion_and_marks_gap():
    provider = FakeProvider()
    service, _, store, _ = setup({"a": provider})
    service.sync("a")
    provider.expired = True
    provider.initial_ids = ["m2"]
    del provider.docs["m1"]
    provider.docs["m2"] = raw("m2", timestamp=2000)
    provider.history_id = "300"
    service.sync("a")
    assert [row["message_id"] for row in store.messages("a")] == ["m2"]
    assert store.status("a").history_gap is True
    assert store.status("a").cursor == "300"


@pytest.mark.parametrize("state,scope", [
    (ProfileState.PAUSED, "gmail.readonly"), (ProfileState.REVOKED, "gmail.readonly"),
    (ProfileState.DISABLED, "gmail.readonly"), (ProfileState.AUTHORIZED, "gmail.send"),
])
def test_disallowed_profiles_never_call_provider(state, scope):
    provider = FakeProvider()
    service, profiles, store, _ = setup({"a": provider})
    profiles.rows["a"] = GmailProfile("a", provider.account, state=state, granted_scopes=frozenset({scope}))
    with pytest.raises(ProviderError):
        service.sync("a")
    assert provider.calls == 0
    assert store.status("a").cursor is None


def test_wrong_account_is_rejected_without_mailbox_reads():
    provider = FakeProvider()
    service, profiles, store, _ = setup({"a": provider})
    profiles.rows["a"] = GmailProfile("a", "different@example.test", state=ProfileState.AUTHORIZED,
                                      granted_scopes=frozenset({"gmail.readonly"}))
    with pytest.raises(ProviderError, match="account_mismatch"):
        service.sync("a")
    assert store.status("a").problem_code == "account_mismatch"
    assert store.messages("a") == []


def test_rate_limit_retries_are_bounded():
    provider = FakeProvider()
    service, _, _, waits = setup({"a": provider}, max_attempts=2)
    service.sync("a")
    provider.transient = 1
    service.sync("a")
    assert waits == [1]
    provider.transient = 3
    with pytest.raises(ProviderError, match="rate_limit"):
        service.sync("a")
    assert waits == [1, 1]


@pytest.mark.parametrize("subject,category", [
    ("New recruiter outreach", "recruiter"), ("Interview schedule", "interview"),
    ("Right-to-represent request", "rtr"), ("Your offer letter", "offer"),
    ("Automatic reply", "automated"), ("Your application for Application Developer", "automated"),
    ("We decided to move forward with other candidates", "automated"),
    ("Newsletter discount", "irrelevant"), ("2 Hours till Submission Deadline!", "irrelevant"),
    ("Hello", "uncertain"), ("Interview offer letter", "uncertain"),
])
def test_explainable_categories(subject, category):
    result = classify("m1", subject, "", "sender@example.test")
    assert result.category == category
    assert result.reason
    assert result.source_message_id == "m1"
    assert result.rule_version == "1"


def test_excerpt_expires_and_status_never_contains_content():
    provider = FakeProvider(messages={"m1": raw(snippet="private invented message", subject="Hello")})
    service, _, store, _ = setup({"a": provider})
    service.sync("a")
    assert "private invented message" not in str(store.status("a"))
    assert store.messages("a")[0]["excerpt"] == "private invented message"
    store.db.execute("UPDATE messages SET excerpt_expires_at = ? WHERE profile_id = ?", ("2000-01-01T00:00:00+00:00", "a"))
    assert store.messages("a")[0]["excerpt"] is None
    provider.history = [Change("upsert", "m1")]
    service.sync("a")
    assert store.messages("a")[0]["excerpt"] is None


def test_failure_after_commit_can_be_replayed_safely():
    provider = FakeProvider()
    service, _, store, _ = setup({"a": provider})
    service.sync("a")
    provider.docs["m2"] = raw("m2", timestamp=2000)
    provider.history = [Change("upsert", "m2")]
    provider.history_id = "101"
    original_apply = store.apply

    def committed_then_interrupted(*args, **kwargs):
        original_apply(*args, **kwargs)
        raise RuntimeError("synthetic interruption after commit")

    store.apply = committed_then_interrupted
    with pytest.raises(RuntimeError):
        service.sync("a")
    store.apply = original_apply
    assert store.status("a").cursor == "101"
    service.sync("a")
    assert [row["message_id"] for row in store.messages("a")] == ["m1", "m2"]


def test_malformed_message_blocks_checkpoint_without_corrupting_prior_mail():
    provider = FakeProvider()
    service, _, store, _ = setup({"a": provider})
    service.sync("a")
    provider.docs["m2"] = raw("m2")
    provider.docs["m2"]["payload"]["headers"] = []
    provider.history = [Change("upsert", "m2")]
    provider.history_id = "101"
    with pytest.raises(ProviderError, match="malformed_message"):
        service.sync("a")
    assert store.status("a").cursor == "100"
    assert store.status("a").problem_code == "malformed_message"
    assert [row["message_id"] for row in store.messages("a")] == ["m1"]


def test_timeline_orders_threads_and_messages_with_stable_ties():
    docs = {
        "m2": raw("m2", "t1", timestamp=1000),
        "m1": raw("m1", "t1", timestamp=1000),
        "m3": raw("m3", "t2", timestamp=2000, sender="client@example.test"),
    }
    service, _, _, _ = setup({"a": FakeProvider(messages=docs)})
    service.sync("a")
    timeline = service.review("a", allowed_profile_ids={"a"})["conversations"]
    assert [item["thread_id"] for item in timeline] == ["t2", "t1"]
    assert [item["message_id"] for item in timeline[1]["messages"]] == ["m1", "m2"]
    assert timeline[1]["messages"][0]["direction"] == "incoming"


def test_quoted_old_request_does_not_drive_classification():
    result = classify("m1", "Re: Update", "Thanks, received.\nOn Monday wrote: Interview tomorrow", "person@example.test")
    assert result.category == "uncertain"
