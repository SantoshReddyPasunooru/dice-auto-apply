from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, timezone
from enum import Enum
from typing import Mapping

from .credentials import CredentialStore
from .oauth import OAuthService, ProviderOAuthError


class ProfileState(str, Enum):
    PENDING = "pending"
    AUTHORIZED = "authorized"
    PAUSED = "paused"
    REVOKED = "revoked"
    DISABLED = "disabled"


class ProfileError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class GmailProfile:
    profile_id: str
    gmail_address: str
    display_name: str = ""
    state: ProfileState = ProfileState.PENDING
    granted_scopes: frozenset[str] = frozenset()
    last_successful_check: datetime | None = None
    problem_code: str | None = None
    problem_summary: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    def __post_init__(self) -> None:
        if not self.profile_id.strip():
            raise ValueError("profile_id is required")
        if "@" not in self.gmail_address or not self.gmail_address.strip():
            raise ValueError("gmail_address must be valid")
        normalized = self.gmail_address.strip().lower()
        object.__setattr__(self, "gmail_address", normalized)
        now = datetime.now(timezone.utc)
        if self.created_at is None:
            object.__setattr__(self, "created_at", now)
        if self.updated_at is None:
            object.__setattr__(self, "updated_at", now)


class ProfileManager:
    def __init__(self, credential_store: CredentialStore, oauth: OAuthService):
        self._credential_store = credential_store
        self._oauth = oauth
        self._profiles: dict[str, GmailProfile] = {}

    def register(self, profile_id: str, gmail_address: str, display_name: str = "") -> GmailProfile:
        if profile_id in self._profiles:
            raise ProfileError("duplicate_profile", "profile already exists")
        profile = GmailProfile(profile_id, gmail_address, display_name)
        self._profiles[profile_id] = profile
        return profile

    def get(self, profile_id: str) -> GmailProfile:
        try:
            return self._profiles[profile_id]
        except KeyError as error:
            raise ProfileError("profile_not_found", "profile does not exist") from error

    def authorize(self, profile_id: str, authorization_code: str) -> GmailProfile:
        profile = self.get(profile_id)
        self._ensure_authorizable(profile)
        try:
            credential = self._oauth.authorize(profile.profile_id, profile.gmail_address, authorization_code)
        except ProviderOAuthError as error:
            return self._handle_oauth_failure(profile, error)
        return self._save(
            profile,
            state=ProfileState.AUTHORIZED,
            granted_scopes=credential.scopes,
            problem_code=None,
            problem_summary=None,
        )

    def refresh(self, profile_id: str) -> GmailProfile:
        profile = self.get(profile_id)
        credential = self._credential_store.get(profile_id)
        if credential is None:
            return self._save_problem(profile, "missing_credentials", "Gmail authorization is missing")
        try:
            refreshed = self._oauth.refresh(credential)
        except ProviderOAuthError as error:
            return self._handle_oauth_failure(profile, error)
        return self._save(
            profile,
            state=ProfileState.AUTHORIZED,
            granted_scopes=refreshed.scopes,
            problem_code=None,
            problem_summary=None,
        )

    def pause(self, profile_id: str) -> GmailProfile:
        profile = self.get(profile_id)
        if profile.state is ProfileState.DISABLED:
            raise ProfileError("invalid_transition", "disabled profile cannot be paused")
        return self._save(profile, state=ProfileState.PAUSED, problem_code="paused", problem_summary="Gmail access is paused")

    def resume(self, profile_id: str) -> GmailProfile:
        profile = self.get(profile_id)
        if profile.state is not ProfileState.PAUSED:
            raise ProfileError("invalid_transition", "only paused profiles can be resumed")
        if self._credential_store.get(profile_id) is None:
            return self._save_problem(profile, "missing_credentials", "reauthorization is required")
        return self._save(profile, state=ProfileState.AUTHORIZED, problem_code=None, problem_summary=None)

    def revoke(self, profile_id: str) -> GmailProfile:
        profile = self.get(profile_id)
        self._credential_store.delete(profile_id)
        return self._save(profile, state=ProfileState.REVOKED, granted_scopes=frozenset(), problem_code="revoked", problem_summary="Google authorization was revoked")

    def disable(self, profile_id: str) -> GmailProfile:
        profile = self.get(profile_id)
        self._credential_store.delete(profile_id)
        return self._save(profile, state=ProfileState.DISABLED, granted_scopes=frozenset(), problem_code="disabled", problem_summary="Profile is disabled")

    def enable(self, profile_id: str) -> GmailProfile:
        profile = self.get(profile_id)
        if profile.state is not ProfileState.DISABLED:
            raise ProfileError("invalid_transition", "only disabled profiles can be enabled")
        return self._save(profile, state=ProfileState.PENDING, problem_code=None, problem_summary=None)

    def health(self, profile_id: str) -> Mapping[str, object]:
        profile = self.get(profile_id)
        credential = self._credential_store.get(profile_id)
        if profile.state is ProfileState.AUTHORIZED and credential is not None:
            try:
                self._oauth.verify_account(credential, profile.gmail_address)
            except ProviderOAuthError as error:
                if error.code in {"revoked", "invalid_grant"}:
                    self._credential_store.delete(profile_id)
                    profile = self._save_problem(profile, "revoked", "Google authorization must be renewed")
                elif error.code == "account_mismatch":
                    profile = self._save_problem(profile, "account_mismatch", "Google returned a different Gmail address")
                else:
                    profile = self._save_problem(profile, error.code, "Gmail health check could not be completed")
            else:
                profile = self._save(
                    profile,
                    last_successful_check=datetime.now(timezone.utc),
                    problem_code=None,
                    problem_summary=None,
                )
            credential = self._credential_store.get(profile_id)
        health = {
            "profile_id": profile.profile_id,
            "gmail_address": profile.gmail_address,
            "state": profile.state.value,
            "granted_scopes": sorted(profile.granted_scopes),
            "last_successful_check": profile.last_successful_check,
            "problem_code": profile.problem_code,
            "problem_summary": profile.problem_summary,
            "has_credentials": credential is not None,
        }
        if profile.state is ProfileState.AUTHORIZED and credential is None:
            health["state"] = ProfileState.REVOKED.value
            health["problem_code"] = "missing_credentials"
            health["problem_summary"] = "Gmail authorization is missing"
        return health

    def _ensure_authorizable(self, profile: GmailProfile) -> None:
        if profile.state is ProfileState.DISABLED:
            raise ProfileError("invalid_transition", "disabled profile must be enabled before authorization")
        if profile.state is ProfileState.PAUSED:
            raise ProfileError("invalid_transition", "paused profile must be resumed before authorization")

    def _handle_oauth_failure(self, profile: GmailProfile, error: ProviderOAuthError) -> GmailProfile:
        if error.code == "account_mismatch":
            self._save_problem(profile, "account_mismatch", "Google returned a different Gmail address")
            raise ProfileError("account_mismatch", "Google returned a different Gmail address") from error
        if error.code in {"revoked", "invalid_grant"}:
            self._credential_store.delete(profile.profile_id)
            return self._save_problem(profile, "revoked", "Google authorization must be renewed")
        if error.code == "missing_scopes":
            return self._save_problem(profile, "missing_scopes", "Required Gmail permissions were not granted")
        return self._save_problem(profile, error.code, "Gmail authorization could not be completed")

    def _save_problem(self, profile: GmailProfile, code: str, summary: str) -> GmailProfile:
        state = ProfileState.REVOKED if code == "revoked" else profile.state
        return self._save(profile, state=state, problem_code=code, problem_summary=summary)

    def _save(self, profile: GmailProfile, **changes: object) -> GmailProfile:
        updated = replace(profile, updated_at=datetime.now(timezone.utc), **changes)
        self._profiles[profile.profile_id] = updated
        return updated
