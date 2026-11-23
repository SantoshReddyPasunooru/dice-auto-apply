"""Required-field fingerprint is a stable 12-hex hash."""
from automation.workflows.fingerprint import fingerprint_fields, fingerprint_hash


CHIME_SWE = [
    "First Name*",
    "Email*",
    "LinkedIn Profile*",
    "I have a disability:*",
    "By checking this box, I consent to Chime Financial, Inc*",
]
CHIME_SWE_REORDERED = list(reversed(CHIME_SWE))
CHIME_INTERN = CHIME_SWE + ["Graduation Date*"]


class TestFingerprint:
    def test_normalizes_case_and_stars(self):
        assert fingerprint_fields(["Email*", "  FIRST NAME * "]) == ["email", "first name"]

    def test_same_labels_same_hash_regardless_of_order(self):
        assert fingerprint_hash(CHIME_SWE) == fingerprint_hash(CHIME_SWE_REORDERED)
        assert len(fingerprint_hash(CHIME_SWE)) == 12

    def test_extra_required_field_is_a_new_family(self):
        assert fingerprint_hash(CHIME_SWE) != fingerprint_hash(CHIME_INTERN)

    def test_hash_is_hex(self):
        digest = fingerprint_hash(CHIME_SWE)
        int(digest, 16)
