from pathlib import Path
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from recruiter_extraction.extractor import extract_message
from recruiter_extraction.store import RecruiterStore


def message(profile="a", message_id="m1", thread_id="t1", sender="recruiter@example.test",
            subject="Interview for Senior Engineer", excerpt="Hi, I am Jane Doe at Example Health. Call me at (512) 555-0100. Role: Senior Engineer https://jobs.example.test/1"):
    return {
        "profile_id": profile, "message_id": message_id, "thread_id": thread_id,
        "sender": sender, "recipients": ("client@example.test",), "subject": subject,
        "excerpt": excerpt,
    }


def test_extracts_all_supported_fields_with_evidence():
    fields = extract_message("a", message())
    assert fields["email"].value == "recruiter@example.test"
    assert fields["phone"].value == "(512) 555-0100"
    assert fields["name"].value == "Jane Doe"
    assert fields["company"].value == "Example Health"
    assert fields["role"].value == "Senior Engineer"
    assert fields["links"][0].value == "https://jobs.example.test/1"
    assert fields["email"].evidence[0].profile_id == "a"
    assert fields["email"].evidence[0].message_id == "m1"


def test_missing_details_do_not_get_invented():
    fields = extract_message("a", message(excerpt="Hello, please review this.", subject="Interview"))
    assert "phone" not in fields
    assert "name" not in fields
    assert fields["email"].value == "recruiter@example.test"


def test_store_is_idempotent_and_profile_scoped(tmp_path):
    store = RecruiterStore(tmp_path / "recruiters.sqlite3")
    fields_a = extract_message("a", message(profile="a"))
    fields_b = extract_message("b", message(profile="b"))
    store.upsert("a", fields_a)
    store.upsert("a", fields_a)
    store.upsert("b", fields_b)
    assert len(store.records("a")) == 1
    assert len(store.records("b")) == 1
    assert store.records("a")[0]["profile_id"] == "a"
    assert store.records("b")[0]["profile_id"] == "b"
    store.close()


def test_conflicting_values_remain_visible(tmp_path):
    store = RecruiterStore(tmp_path / "recruiters.sqlite3")
    store.upsert("a", extract_message("a", message(message_id="m1", excerpt="Thanks, Jane Doe at Example Health. Role: Engineer")))
    store.upsert("a", extract_message("a", message(message_id="m2", subject="Interview", excerpt="Thanks, Jane Doe at Other Health. Role: Engineer")))
    record = store.records("a")[0]
    assert record["fields"]["company"]["state"] == "conflict"
    assert len(record["conflicts"]["company"]) == 1
    store.close()


def test_invalid_links_are_ignored():
    fields = extract_message("a", message(excerpt="Interview. See javascript:alert(1) and https://safe.example.test/job."))
    assert [item.value for item in fields["links"]] == ["https://safe.example.test/job"]
