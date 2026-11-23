"""Narrow JSON bridge for the authenticated dashboard Gmail routes."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from dataclasses import asdict
from pathlib import Path

from .models import ProviderError
from .provider import GoogleGmailReader
from .service import InboxService
from .store import SQLiteInboxStore


class _Profiles:
    def __init__(self, profile):
        self.profile = profile

    def get(self, profile_id):
        if profile_id != self.profile.profile_id:
            raise PermissionError("profile review is not authorized")
        return self.profile


def _profile(profile_id: str, email: str, scopes: frozenset[str]):
    # Reuse the Phase 2 profile contract without editing its implementation.
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "2026-10-28-customer-gmail-profiles"))
    from gmail_profiles.lifecycle import GmailProfile, ProfileState
    return GmailProfile(profile_id, email, state=ProfileState.AUTHORIZED, granted_scopes=scopes)


def _save_refreshed_token(token_path: Path, credentials) -> None:
    fd, temporary = tempfile.mkstemp(prefix=".gmail-token-", dir=token_path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(credentials.to_json())
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, token_path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def _provider(token_path: Path):
    from google.auth.transport.requests import Request
    from google.auth.exceptions import RefreshError
    from google.oauth2.credentials import Credentials
    from googleapiclient.discovery import build

    credentials = Credentials.from_authorized_user_file(str(token_path))
    if not credentials.valid and credentials.expired and credentials.refresh_token:
        try:
            credentials.refresh(Request())
        except RefreshError as error:
            if "invalid_grant" in str(error).lower() or "revoked" in str(error).lower():
                raise ProviderError("authorization") from None
            raise ProviderError("provider_failure") from None
        _save_refreshed_token(token_path, credentials)
    if not credentials.valid:
        raise ProviderError("authorization")
    return GoogleGmailReader(build("gmail", "v1", credentials=credentials, cache_discovery=False))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("sync", "review"))
    parser.add_argument("--profile-id", required=True)
    parser.add_argument("--email", required=True)
    parser.add_argument("--db", required=True)
    parser.add_argument("--token")
    args = parser.parse_args()
    if not args.profile_id.strip() or not args.email.strip():
        print(json.dumps({"error": "invalid_profile"}))
        return 2

    store = None
    try:
        scopes = frozenset()
        if args.mode == "sync":
            if not args.token:
                raise ProviderError("authorization")
            from google.oauth2.credentials import Credentials
            credentials = Credentials.from_authorized_user_file(args.token)
            scopes = frozenset(credentials.scopes or ())
        profile = _profile(args.profile_id, args.email, scopes)
        store = SQLiteInboxStore(args.db)
        provider_for = lambda _profile_id: _provider(Path(args.token))
        service = InboxService(_Profiles(profile), provider_for, store)
        if args.mode == "sync":
            service.sync(args.profile_id)
        result = service.review(args.profile_id, allowed_profile_ids={args.profile_id})
        result["sync"] = asdict(result["sync"])
        if result["sync"]["last_success_at"]:
            result["sync"]["last_success_at"] = result["sync"]["last_success_at"].isoformat()
        print(json.dumps(result))
        return 0
    except (ProviderError, PermissionError, ValueError, OSError) as error:
        code = error.code if isinstance(error, ProviderError) else "inbox_unavailable"
        print(json.dumps({"error": code}))
        return 1
    except Exception:
        print(json.dumps({"error": "inbox_unavailable"}))
        return 1
    finally:
        if store:
            store.close()


if __name__ == "__main__":
    raise SystemExit(main())
