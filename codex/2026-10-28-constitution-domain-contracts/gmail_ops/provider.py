from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping, Protocol, Sequence


@dataclass(frozen=True)
class ProviderFailure(Exception):
    category: str
    message: str

    def __str__(self) -> str:
        return self.message


class GmailProvider(Protocol):
    def get_profile(self) -> Mapping[str, Any]: ...

    def list_messages(self, query: str) -> Sequence[Mapping[str, Any]]: ...

    def create_draft(self, payload: Mapping[str, Any]) -> Mapping[str, Any]: ...

    def send_message(self, payload: Mapping[str, Any]) -> Mapping[str, Any]: ...
