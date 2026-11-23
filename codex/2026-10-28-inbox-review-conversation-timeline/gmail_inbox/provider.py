"""Read-only Gmail API boundary. A Google discovery service is injected by the caller."""

from __future__ import annotations

from typing import Any, Mapping, Protocol

from .models import Change, Page, ProviderError


class InboxProvider(Protocol):
    def get_account(self) -> str: ...
    def current_history_id(self) -> str: ...
    def list_initial(self, page_token: str | None, limit: int) -> Page[str]: ...
    def list_history(self, cursor: str, page_token: str | None, limit: int) -> Page[Change]: ...
    def get_message(self, message_id: str) -> Mapping[str, Any]: ...


def _execute(request_factory: Any) -> Mapping[str, Any]:
    try:
        return request_factory().execute()
    except Exception as error:
        status = getattr(getattr(error, "resp", None), "status", None)
        if status == 429:
            code = "rate_limit"
        elif status == 404:
            code = "history_expired"
        elif status in (401, 403):
            code = "authorization"
        elif status in (500, 502, 503, 504):
            code = "transient"
        else:
            code = "provider_failure"
        raise ProviderError(code) from None


class GoogleGmailReader:
    """Uses a pre-authorized google-api-python-client discovery service."""

    def __init__(self, service: Any):
        self._users = service.users()

    def get_account(self) -> str:
        result = _execute(lambda: self._users.getProfile(userId="me"))
        address = str(result.get("emailAddress", "")).strip().lower()
        if not address:
            raise ProviderError("account_unknown")
        return address

    def current_history_id(self) -> str:
        result = _execute(lambda: self._users.getProfile(userId="me"))
        cursor = str(result.get("historyId", ""))
        if not cursor:
            raise ProviderError("history_unavailable")
        return cursor

    def list_initial(self, page_token: str | None, limit: int) -> Page[str]:
        args: dict[str, Any] = {"userId": "me", "maxResults": limit}
        if page_token:
            args["pageToken"] = page_token
        result = _execute(lambda: self._users.messages().list(**args))
        return Page(tuple(str(row["id"]) for row in result.get("messages", ())), result.get("nextPageToken"))

    def list_history(self, cursor: str, page_token: str | None, limit: int) -> Page[Change]:
        args: dict[str, Any] = {"userId": "me", "startHistoryId": cursor, "maxResults": limit}
        if page_token:
            args["pageToken"] = page_token
        result = _execute(lambda: self._users.history().list(**args))
        changes: list[Change] = []
        for record in result.get("history", ()):
            for key in ("messagesAdded", "labelsAdded", "labelsRemoved"):
                for row in record.get(key, ()):
                    changes.append(Change("upsert", str(row["message"]["id"])))
            for row in record.get("messagesDeleted", ()):
                changes.append(Change("delete", str(row["message"]["id"])))
        return Page(tuple(changes), result.get("nextPageToken"))

    def get_message(self, message_id: str) -> Mapping[str, Any]:
        try:
            return _execute(lambda: self._users.messages().get(userId="me", id=message_id, format="metadata"))
        except ProviderError as error:
            if error.code == "history_expired":
                raise ProviderError("message_missing") from None
            raise
