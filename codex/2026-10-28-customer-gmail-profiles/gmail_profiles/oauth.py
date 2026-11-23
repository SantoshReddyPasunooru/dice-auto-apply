from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Mapping, Protocol

from .credentials import Credential, CredentialStore


class ProviderOAuthError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class OAuthProvider(Protocol):
    def exchange_code(self, authorization_code: str) -> Mapping[str, object]: ...

    def refresh_token(self, refresh_token: str) -> Mapping[str, object]: ...

    def get_account(self, access_token: str) -> Mapping[str, object]: ...


@dataclass(frozen=True)
class OAuthResult:
    email_address: str
    access_token: str
    refresh_token: str | None
    scopes: frozenset[str]
    expires_at: datetime | None


class OAuthService:
    def __init__(
        self,
        provider: OAuthProvider,
        credential_store: CredentialStore,
        required_scopes: frozenset[str],
    ):
        self._provider = provider
        self._credential_store = credential_store
        self._required_scopes = required_scopes

    def authorize(self, profile_id: str, expected_email: str, authorization_code: str) -> Credential:
        self._require_inputs(profile_id, expected_email, authorization_code)
        try:
            payload = self._provider.exchange_code(authorization_code)
        except Exception as error:
            raise self._map_provider_error(error) from error
        result = self._parse_result(payload)
        self._verify_account(expected_email, result.email_address)
        self._verify_scopes(result.scopes)
        credential = Credential(
            profile_id=profile_id,
            access_token=result.access_token,
            refresh_token=result.refresh_token,
            scopes=result.scopes,
            expires_at=result.expires_at,
        )
        self._credential_store.put(credential)
        return credential

    def refresh(self, credential: Credential) -> Credential:
        if not credential.refresh_token:
            raise ProviderOAuthError("revoked", "profile has no refresh token")
        try:
            payload = self._provider.refresh_token(credential.refresh_token)
        except Exception as error:
            raise self._map_provider_error(error) from error
        result = self._parse_result(payload, fallback_refresh_token=credential.refresh_token)
        self._verify_scopes(result.scopes)
        refreshed = Credential(
            profile_id=credential.profile_id,
            access_token=result.access_token,
            refresh_token=result.refresh_token,
            scopes=result.scopes,
            expires_at=result.expires_at,
        )
        self._credential_store.put(refreshed)
        return refreshed

    def verify_account(self, credential: Credential, expected_email: str) -> str:
        try:
            payload = self._provider.get_account(credential.access_token)
        except Exception as error:
            raise self._map_provider_error(error) from error
        actual_email = self._email_from_payload(payload)
        self._verify_account(expected_email, actual_email)
        return actual_email

    def _parse_result(
        self,
        payload: Mapping[str, object],
        fallback_refresh_token: str | None = None,
    ) -> OAuthResult:
        email_address = self._email_from_payload(payload)
        access_token = self._text(payload.get("access_token"), "access_token")
        refresh_token = payload.get("refresh_token") or fallback_refresh_token
        if refresh_token is not None:
            refresh_token = self._text(refresh_token, "refresh_token")
        scopes = frozenset(str(scope).strip() for scope in payload.get("scopes", ()))
        expires_at = payload.get("expires_at")
        if expires_at is not None and not isinstance(expires_at, datetime):
            raise ProviderOAuthError("invalid_response", "expires_at must be a datetime")
        return OAuthResult(email_address, access_token, refresh_token, scopes, expires_at)

    def _verify_account(self, expected_email: str, actual_email: str) -> None:
        if expected_email.strip().lower() != actual_email.strip().lower():
            raise ProviderOAuthError("account_mismatch", "authenticated Gmail account does not match profile")

    def _verify_scopes(self, scopes: frozenset[str]) -> None:
        missing = self._required_scopes.difference(scopes)
        if missing:
            raise ProviderOAuthError("missing_scopes", f"missing Gmail permissions: {', '.join(sorted(missing))}")

    def _map_provider_error(self, error: Exception) -> ProviderOAuthError:
        if isinstance(error, ProviderOAuthError):
            return error
        code = getattr(error, "code", "provider_error")
        return ProviderOAuthError(str(code), "Google authorization provider request failed")

    def _email_from_payload(self, payload: Mapping[str, object]) -> str:
        return self._text(payload.get("email_address"), "email_address").lower()

    def _text(self, value: object, field_name: str) -> str:
        if not isinstance(value, str) or not value.strip():
            raise ProviderOAuthError("invalid_response", f"OAuth response is missing {field_name}")
        return value.strip()

    def _require_inputs(self, profile_id: str, expected_email: str, authorization_code: str) -> None:
        if not profile_id.strip() or not expected_email.strip() or not authorization_code.strip():
            raise ProviderOAuthError("invalid_request", "profile_id, expected_email, and authorization_code are required")
