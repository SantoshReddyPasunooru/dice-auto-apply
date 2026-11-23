from datetime import datetime, timezone

import pytest

from gmail_profiles.credentials import InMemoryCredentialStore
from gmail_profiles.lifecycle import ProfileError, ProfileManager, ProfileState
from gmail_profiles.oauth import OAuthProvider, OAuthService, ProviderOAuthError


REQUIRED_SCOPES = frozenset({"gmail.readonly", "gmail.modify"})


class FakeOAuthProvider(OAuthProvider):
    def __init__(self):
        self.accounts = {}
        self.codes = {}
        self.refreshes = {}
        self.account_checks = []

    def exchange_code(self, authorization_code):
        response = self.codes.get(authorization_code)
        if isinstance(response, Exception):
            raise response
        return response

    def refresh_token(self, refresh_token):
        response = self.refreshes.get(refresh_token)
        if isinstance(response, Exception):
            raise response
        return response

    def get_account(self, access_token):
        self.account_checks.append(access_token)
        return self.accounts[access_token]


def build_manager():
    provider = FakeOAuthProvider()
    store = InMemoryCredentialStore()
    service = OAuthService(provider, store, REQUIRED_SCOPES)
    return ProfileManager(store, service), provider, store


def token_response(email, access_token, refresh_token="refresh-token", scopes=REQUIRED_SCOPES):
    return {
        "email_address": email,
        "access_token": access_token,
        "refresh_token": refresh_token,
        "scopes": scopes,
        "expires_at": datetime.now(timezone.utc),
    }


def test_two_profiles_register_independently():
    manager, _, _ = build_manager()

    first = manager.register("customer-a", "alex@example.test", "Alex")
    second = manager.register("customer-b", "blair@example.test", "Blair")

    assert first.state is ProfileState.PENDING
    assert second.state is ProfileState.PENDING
    assert manager.get("customer-a").gmail_address == "alex@example.test"
    assert manager.get("customer-b").gmail_address == "blair@example.test"


def test_successful_authorization_is_stored_under_the_matching_profile():
    manager, provider, store = build_manager()
    manager.register("customer-a", "alex@example.test")
    provider.codes["code-a"] = token_response("alex@example.test", "access-a")

    profile = manager.authorize("customer-a", "code-a")

    assert profile.state is ProfileState.AUTHORIZED
    assert store.get("customer-a").access_token == "access-a"
    assert store.get("customer-b") is None


def test_wrong_account_is_rejected_before_credentials_are_stored():
    manager, provider, store = build_manager()
    manager.register("customer-a", "alex@example.test")
    provider.codes["wrong-code"] = token_response("different@example.test", "access-wrong")

    with pytest.raises(ProfileError, match="different Gmail address") as error:
        manager.authorize("customer-a", "wrong-code")

    assert error.value.code == "account_mismatch"
    assert store.get("customer-a") is None
    assert manager.get("customer-a").state is ProfileState.PENDING
    assert manager.health("customer-a")["problem_code"] == "account_mismatch"


def test_missing_scopes_leave_profile_pending_without_credentials():
    manager, provider, store = build_manager()
    manager.register("customer-a", "alex@example.test")
    provider.codes["limited-code"] = token_response("alex@example.test", "access-a", scopes=frozenset({"gmail.readonly"}))

    profile = manager.authorize("customer-a", "limited-code")

    assert profile.state is ProfileState.PENDING
    assert profile.problem_code == "missing_scopes"
    assert store.get("customer-a") is None


def test_refresh_updates_only_the_target_profile():
    manager, provider, store = build_manager()
    manager.register("customer-a", "alex@example.test")
    manager.register("customer-b", "blair@example.test")
    provider.codes["code-a"] = token_response("alex@example.test", "access-a", "refresh-a")
    provider.codes["code-b"] = token_response("blair@example.test", "access-b", "refresh-b")
    manager.authorize("customer-a", "code-a")
    manager.authorize("customer-b", "code-b")
    provider.refreshes["refresh-a"] = token_response("alex@example.test", "access-a-new", "refresh-a")

    manager.refresh("customer-a")

    assert store.get("customer-a").access_token == "access-a-new"
    assert store.get("customer-b").access_token == "access-b"
    assert manager.get("customer-b").state is ProfileState.AUTHORIZED


def test_revoked_token_moves_only_one_profile_to_revoked():
    manager, provider, store = build_manager()
    manager.register("customer-a", "alex@example.test")
    manager.register("customer-b", "blair@example.test")
    provider.codes["code-a"] = token_response("alex@example.test", "access-a", "refresh-a")
    provider.codes["code-b"] = token_response("blair@example.test", "access-b", "refresh-b")
    manager.authorize("customer-a", "code-a")
    manager.authorize("customer-b", "code-b")
    provider.refreshes["refresh-a"] = ProviderOAuthError("revoked", "revoked")

    profile = manager.refresh("customer-a")

    assert profile.state is ProfileState.REVOKED
    assert store.get("customer-a") is None
    assert manager.get("customer-b").state is ProfileState.AUTHORIZED
    assert store.get("customer-b").access_token == "access-b"


def test_paused_profile_cannot_be_authorized_or_resumed_without_credentials():
    manager, provider, store = build_manager()
    manager.register("customer-a", "alex@example.test")
    provider.codes["code-a"] = token_response("alex@example.test", "access-a")
    manager.authorize("customer-a", "code-a")
    manager.pause("customer-a")

    with pytest.raises(ProfileError, match="paused profile"):
        manager.authorize("customer-a", "code-a")

    store.delete("customer-a")
    resumed = manager.resume("customer-a")
    assert resumed.state is ProfileState.PAUSED
    assert resumed.problem_code == "missing_credentials"


def test_disabled_profile_requires_enable_before_authorization():
    manager, provider, _ = build_manager()
    manager.register("customer-a", "alex@example.test")
    provider.codes["code-a"] = token_response("alex@example.test", "access-a")
    manager.disable("customer-a")

    with pytest.raises(ProfileError, match="disabled profile"):
        manager.authorize("customer-a", "code-a")

    enabled = manager.enable("customer-a")
    assert enabled.state is ProfileState.PENDING


def test_health_is_safe_and_profile_scoped():
    manager, provider, _ = build_manager()
    manager.register("customer-a", "alex@example.test")
    manager.register("customer-b", "blair@example.test")
    provider.codes["code-a"] = token_response("alex@example.test", "secret-access", "secret-refresh")
    manager.authorize("customer-a", "code-a")
    provider.accounts["secret-access"] = {"email_address": "alex@example.test"}

    health_a = manager.health("customer-a")
    health_b = manager.health("customer-b")

    assert health_a["state"] == "authorized"
    assert health_a["has_credentials"] is True
    assert health_a["last_successful_check"] is not None
    assert "secret-access" not in repr(health_a)
    assert health_b["state"] == "pending"
    assert health_b["has_credentials"] is False


def test_health_check_rejects_a_changed_authenticated_account():
    manager, provider, _ = build_manager()
    manager.register("customer-a", "alex@example.test")
    provider.codes["code-a"] = token_response("alex@example.test", "access-a")
    manager.authorize("customer-a", "code-a")
    provider.accounts["access-a"] = {"email_address": "different@example.test"}

    health = manager.health("customer-a")

    assert health["state"] == "authorized"
    assert health["problem_code"] == "account_mismatch"
    assert health["has_credentials"] is True


def test_provider_error_is_safe_and_does_not_leak_error_details():
    manager, provider, _ = build_manager()
    manager.register("customer-a", "alex@example.test")
    provider.codes["bad-code"] = ProviderOAuthError("provider_error", "token=secret-value")

    profile = manager.authorize("customer-a", "bad-code")

    assert profile.state is ProfileState.PENDING
    assert profile.problem_code == "provider_error"
    assert profile.problem_summary == "Gmail authorization could not be completed"
    assert "secret-value" not in repr(profile)
