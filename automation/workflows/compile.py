"""Turn a successful session into profile-bound replay steps."""
from __future__ import annotations

import re

PROFILE_KEYS = (
    "first_name",
    "last_name",
    "preferred_first_name",
    "email",
    "phone",
    "linkedin_url",
    "resume_path",
)


# label-text → (profile_key, op, role) — tried in order, first match wins
_LABEL_MAP = [
    (re.compile(r'\bfirst\s*name\b', re.I),                              'first_name',           'fill',   'textbox'),
    (re.compile(r'\blast\s*name\b|\bsurname\b|\bfamily\s*name\b', re.I), 'last_name',            'fill',   'textbox'),
    (re.compile(r'\bpreferred\s*(?:first\s*)?name\b|\bnickname\b', re.I),'preferred_first_name', 'fill',   'textbox'),
    (re.compile(r'\bemail\b',                                     re.I), 'email',                'fill',   'textbox'),
    (re.compile(r'\bphone\b|\bmobile\b|\bcell\b',                 re.I), 'phone',                'fill',   'textbox'),
    (re.compile(r'\blinkedin\b',                                  re.I), 'linkedin_url',         'fill',   'textbox'),
    (re.compile(r'\bresume\b|\bcurriculum\s*vitae\b|\bcv\b',      re.I), 'resume_path',          'upload', ''),
]


def steps_from_labels(labels: list[str]) -> list[dict]:
    """Derive profile-bound replay steps from the initial ARIA field labels.

    Used when an admin fills the form manually (no recorded action log).
    Matches each label against known profile fields and produces steps that
    ``engine.run_steps`` can replay for any applicant.
    """
    steps: list[dict] = []
    seen: set[str] = set()
    for label in labels:
        for pattern, key, op, role in _LABEL_MAP:
            if key in seen:
                continue
            if pattern.search(label):
                if op == 'upload':
                    steps.append({'op': 'upload', 'name': label, 'value': f'profile.{key}'})
                else:
                    steps.append({'op': op, 'role': role, 'name': label, 'value': f'profile.{key}'})
                seen.add(key)
                break
    return steps


def compile_steps(actions: list[dict], applicant: dict) -> list[dict]:
    reverse = {}
    for key in PROFILE_KEYS:
        value = applicant.get(key)
        if value:
            reverse[str(value)] = f"profile.{key}"
    compiled = []
    for action in actions:
        step = dict(action)
        raw = step.get("value")
        if raw is not None and str(raw) in reverse:
            step["value"] = reverse[str(raw)]
        compiled.append(step)
    return compiled
