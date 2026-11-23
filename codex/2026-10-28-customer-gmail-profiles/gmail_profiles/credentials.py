from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol


@dataclass(frozen=True, repr=False)
class Credential:
    profile_id: str
    access_token: str
    refresh_token: str | None
    scopes: frozenset[str]
    expires_at: datetime | None = None

    def __repr__(self) -> str:
        return (
            f"Credential(profile_id={self.profile_id!r}, access_token='[REDACTED]', "
            f"refresh_token={'[REDACTED]' if self.refresh_token else None!r}, "
            f"scopes={self.scopes!r}, expires_at={self.expires_at!r})"
        )


class CredentialStore(Protocol):
    def get(self, profile_id: str) -> Credential | None: ...

    def put(self, credential: Credential) -> None: ...

    def delete(self, profile_id: str) -> None: ...


class InMemoryCredentialStore:
    def __init__(self) -> None:
        self._credentials: dict[str, Credential] = {}

    def get(self, profile_id: str) -> Credential | None:
        return self._credentials.get(profile_id)

    def put(self, credential: Credential) -> None:
        if not credential.profile_id.strip():
            raise ValueError("profile_id is required")
        self._credentials[credential.profile_id] = credential

    def delete(self, profile_id: str) -> None:
        self._credentials.pop(profile_id, None)
