"""Chime families are keyed by fingerprint; labels auto-save with collision suffix."""
from pathlib import Path

from automation.workflows.family import find_family, save_family
from automation.workflows.fingerprint import fingerprint_hash
from automation.workflows.labels import propose_label


FIELDS = ["email", "first name", "resume", "linkedin"]
OTHER = ["email", "first name", "resume", "graduation date"]


class TestProposeLabel:
    def test_software_engineer_infrastructure_becomes_swe_infra(self):
        assert propose_label("Chime", "Software Engineer, Infrastructure", FIELDS, set()) == "swe-infra"

    def test_collision_gets_numeric_suffix(self):
        assert propose_label("Chime", "Software Engineer, Infrastructure", FIELDS, {"swe-infra"}) == "swe-infra-2"


class TestFamilyStore:
    def test_save_and_find_by_fingerprint(self, tmp_path: Path):
        digest = fingerprint_hash(FIELDS)
        save_family(
            tmp_path, "Chime", "swe-infra", digest, FIELDS,
            playbook="# playbook", steps=[{"op": "fill", "name": "Email"}],
            source_title="Software Engineer, Infrastructure",
        )
        found = find_family(tmp_path, "Chime", digest)
        assert found is not None
        assert found["label"] == "swe-infra"
        assert found["fingerprint"] == digest
        assert (tmp_path / "chime" / "families" / "swe-infra" / "playbook.md").read_text() == "# playbook"
        assert found["steps"][0]["op"] == "fill"

    def test_unknown_fingerprint_is_missing(self, tmp_path: Path):
        assert find_family(tmp_path, "Chime", "deadbeef0000") is None

    def test_same_label_different_fingerprint_uses_suffix_on_disk(self, tmp_path: Path):
        save_family(tmp_path, "chime", "swe-infra", fingerprint_hash(FIELDS), FIELDS, "a", [], "SE")
        save_family(tmp_path, "chime", "swe-infra", fingerprint_hash(OTHER), OTHER, "b", [], "Intern")
        first = find_family(tmp_path, "chime", fingerprint_hash(FIELDS))
        second = find_family(tmp_path, "chime", fingerprint_hash(OTHER))
        assert first["label"] == "swe-infra"
        assert second["label"] == "swe-infra-2"
