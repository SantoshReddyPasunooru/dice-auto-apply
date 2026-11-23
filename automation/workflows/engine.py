"""Execute compiled JSON steps against a page protocol."""
from __future__ import annotations


def resolve_value(raw, applicant: dict):
    if isinstance(raw, str) and raw.startswith("profile."):
        return applicant.get(raw.split(".", 1)[1], "")
    return raw


def run_steps(page, steps: list[dict], applicant: dict) -> None:
    for step in steps:
        op = step.get("op")
        role = step.get("role") or ""
        name = step.get("name") or ""
        value = resolve_value(step.get("value"), applicant)
        if op == "fill":
            page.fill(role, name, value)
        elif op == "upload":
            page.upload(name, value)
        elif op == "check":
            page.check(name)
        elif op == "click":
            page.click(role, name)
        else:
            raise ValueError(f"unknown step op: {op}")
