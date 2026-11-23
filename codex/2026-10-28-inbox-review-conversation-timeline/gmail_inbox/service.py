"""Authorized, bounded inbox sync and read-only conversation review."""

from __future__ import annotations

import time
import sqlite3
from collections import defaultdict
from datetime import datetime, timezone
from email.utils import getaddresses, parseaddr
from typing import Callable

from .classify import classify
from .models import Change, InboxMessage, ProviderError
from .provider import InboxProvider
from .store import SQLiteInboxStore


READ_SCOPES = {
    "gmail.readonly", "gmail.modify",
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.modify",
}


class InboxService:
    def __init__(self, profiles, provider_for: Callable[[str], InboxProvider], store: SQLiteInboxStore,
                 *, initial_limit: int = 100, page_size: int = 50, max_history_pages: int = 20,
                 max_attempts: int = 3, sleep: Callable[[float], None] = time.sleep):
        if min(initial_limit, page_size, max_history_pages, max_attempts) < 1:
            raise ValueError("sync limits must be positive")
        self.profiles = profiles
        self.provider_for = provider_for
        self.store = store
        self.initial_limit = initial_limit
        self.page_size = min(page_size, 100)
        self.max_history_pages = max_history_pages
        self.max_attempts = max_attempts
        self.sleep = sleep

    def _call(self, operation):
        for attempt in range(self.max_attempts):
            try:
                return operation()
            except ProviderError as error:
                if not error.retryable or attempt + 1 == self.max_attempts:
                    raise
                self.sleep(min(2 ** attempt, 8))
        raise AssertionError("unreachable")

    def sync(self, profile_id: str):
        if not profile_id or not profile_id.strip():
            raise ValueError("profile_id is required")
        profile = self.profiles.get(profile_id)
        state = getattr(profile.state, "value", profile.state)
        if state != "authorized":
            raise ProviderError("authorization")
        if not READ_SCOPES.intersection(profile.granted_scopes):
            raise ProviderError("missing_scopes")
        provider = self.provider_for(profile_id)
        try:
            actual = self._call(provider.get_account)
            if actual.strip().lower() != profile.gmail_address.strip().lower():
                raise ProviderError("account_mismatch")
            status = self.store.status(profile_id)
            if status.cursor:
                try:
                    # A later Gmail change can be replayed safely; advancing past an unseen
                    # change cannot. Capture the target before reading the history pages.
                    cursor = self._call(provider.current_history_id)
                    changes = self._history(profile, provider, status.cursor)
                    gap = status.history_gap
                except ProviderError as error:
                    if error.code != "history_expired":
                        raise
                    changes, cursor = self._rebaseline(profile, provider)
                    gap = True
            else:
                changes, cursor = self._baseline(profile, provider)
                gap = False
            self.store.apply(profile_id, changes, cursor, history_gap=gap)
            return self.store.status(profile_id)
        except ProviderError as error:
            self.store.mark_problem(profile_id, error.code, history_gap=error.code == "history_expired")
            raise
        except (ValueError, KeyError, TypeError, OverflowError):
            self.store.mark_problem(profile_id, "malformed_message")
            raise ProviderError("malformed_message") from None
        except sqlite3.Error:
            self.store.mark_problem(profile_id, "storage_failure")
            raise ProviderError("storage_failure") from None

    def _baseline(self, profile, provider: InboxProvider) -> tuple[list[Change], str]:
        # Capture the bookmark before listing. Mail arriving during the scan is replayed next time.
        cursor = self._call(provider.current_history_id)
        changes: list[Change] = []
        token = None
        pages = 0
        while len(changes) < self.initial_limit:
            pages += 1
            if pages > self.max_history_pages:
                raise ProviderError("initial_page_limit")
            count = min(self.page_size, self.initial_limit - len(changes))
            page = self._call(lambda: provider.list_initial(token, count))
            for message_id in page.items:
                change = self._fetch(profile, provider, message_id)
                if change:
                    changes.append(change)
            token = page.next_page
            if not token:
                break
        return changes, cursor

    def _history(self, profile, provider: InboxProvider, cursor: str) -> list[Change]:
        changes: dict[str, Change] = {}
        token = None
        for _ in range(self.max_history_pages):
            page = self._call(lambda: provider.list_history(cursor, token, self.page_size))
            for item in page.items:
                if item.kind == "delete":
                    changes[item.message_id] = item
                else:
                    fetched = self._fetch(profile, provider, item.message_id)
                    changes[item.message_id] = fetched or Change("delete", item.message_id)
            token = page.next_page
            if not token:
                return list(changes.values())
        raise ProviderError("history_page_limit")

    def _rebaseline(self, profile, provider: InboxProvider) -> tuple[list[Change], str]:
        changes, cursor = self._baseline(profile, provider)
        scanned = {change.message_id for change in changes}
        # A bounded check of previously seen mail finds confirmed deletions. Older
        # unverified mail is kept and the history-gap warning remains visible.
        for message_id in self.store.recent_message_ids(profile.profile_id, self.initial_limit):
            if message_id in scanned:
                continue
            fetched = self._fetch(profile, provider, message_id)
            changes.append(fetched or Change("delete", message_id))
        return changes, cursor

    def _fetch(self, profile, provider: InboxProvider, message_id: str) -> Change | None:
        try:
            raw = self._call(lambda: provider.get_message(message_id))
        except ProviderError as error:
            if error.code == "message_missing":
                return None
            raise
        if str(raw.get("id", "")) != message_id:
            raise ValueError("message identifier mismatch")
        headers = {str(row["name"]).lower(): str(row["value"]) for row in raw.get("payload", {}).get("headers", ())}
        sender = parseaddr(headers.get("from", ""))[1].lower()
        recipients = tuple(address.lower() for _, address in getaddresses([headers.get("to", "")]))
        if not sender or "@" not in sender or not raw.get("threadId") or not raw.get("internalDate"):
            raise ValueError("required Gmail metadata is missing")
        received_at = datetime.fromtimestamp(int(raw["internalDate"]) / 1000, timezone.utc)
        subject = headers.get("subject", "").replace("\r", " ").replace("\n", " ")[:500]
        excerpt = str(raw.get("snippet", "")).replace("\r", " ").strip()[:240]
        message = InboxMessage(
            profile_id=profile.profile_id, message_id=message_id, thread_id=str(raw["threadId"]),
            sender=sender, recipients=recipients, subject=subject, received_at=received_at,
            direction="outgoing" if sender == profile.gmail_address.lower() else "incoming",
            label_ids=tuple(sorted(str(label) for label in raw.get("labelIds", ()))),
            excerpt=excerpt, classification=classify(message_id, subject, excerpt, sender),
        )
        return Change("upsert", message_id, message)

    def review(self, profile_id: str, *, allowed_profile_ids: set[str]) -> dict:
        if not profile_id or profile_id not in allowed_profile_ids:
            raise PermissionError("profile review is not authorized")
        self.profiles.get(profile_id)
        rows = self.store.messages(profile_id)
        # Reapply the current deterministic rules when reviewing stored mail so
        # classification improvements also appear for already-synced messages.
        for row in rows:
            label = classify(row["message_id"], row["subject"], row.get("excerpt") or "", row["sender"])
            row["category"] = label.category
            row["reason"] = label.reason
        grouped: dict[str, list[dict]] = defaultdict(list)
        for row in rows:
            grouped[row["thread_id"]].append(row)
        conversations = []
        for thread_id, messages in grouped.items():
            participants = sorted({address for item in messages for address in (item["sender"], *item["recipients"])})
            conversations.append({
                "thread_id": thread_id, "participants": participants,
                "latest_message_id": messages[-1]["message_id"], "messages": messages,
            })
        # Put the conversation with the newest activity first. Messages inside
        # each conversation remain chronological so the thread reads naturally.
        conversations.sort(key=lambda item: (item["messages"][-1]["received_at"], item["latest_message_id"]), reverse=True)
        return {"profile_id": profile_id, "sync": self.store.status(profile_id), "conversations": conversations}
