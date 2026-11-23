from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

PHASE_3 = Path(__file__).resolve().parents[2] / "2026-10-28-inbox-review-conversation-timeline"
sys.path.insert(0, str(PHASE_3))

from gmail_inbox.store import SQLiteInboxStore
from .store import RecruiterStore
from .extractor import extract_message


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--profile-id", required=True)
    parser.add_argument("--inbox-db", required=True)
    parser.add_argument("--recruiter-db", required=True)
    args = parser.parse_args()
    inbox = None
    recruiters = None
    try:
        if not args.profile_id.strip():
            raise ValueError("profile_id is required")
        if not Path(args.inbox_db).exists():
            print(json.dumps({"profile_id": args.profile_id, "records": [], "messages_scanned": 0}))
            return 0
        inbox = SQLiteInboxStore(args.inbox_db)
        recruiters = RecruiterStore(args.recruiter_db)
        scanned = 0
        for message in inbox.messages(args.profile_id):
            if message.get("category") in {"automated", "irrelevant"}:
                continue
            fields = extract_message(args.profile_id, message)
            recruiters.upsert(args.profile_id, fields)
            scanned += 1
        print(json.dumps({
            "profile_id": args.profile_id,
            "records": recruiters.records(args.profile_id),
            "messages_scanned": scanned,
        }))
        return 0
    except (ValueError, sqlite3.Error, OSError) as error:
        print(json.dumps({"error": "recruiter_extraction_unavailable"}))
        return 1
    finally:
        if inbox:
            inbox.close()
        if recruiters:
            recruiters.close()


if __name__ == "__main__":
    raise SystemExit(main())
