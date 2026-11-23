"""Save and load company form families on disk."""
from __future__ import annotations

import json
from pathlib import Path

from automation.workflows.labels import propose_label


def company_slug(company: str) -> str:
    return (company or "company").strip().lower().replace(" ", "-")


def _families_dir(root: Path, company: str) -> Path:
    return Path(root) / company_slug(company) / "families"


def _unique_label(root: Path, company: str, label: str, fingerprint: str) -> str:
    existing = find_family(root, company, fingerprint)
    if existing:
        return existing["label"]
    taken = {item["label"] for item in list_families(root, company)}
    if label not in taken:
        return label
    return propose_label(company, label, [], taken)


def list_families(root: Path, company: str) -> list[dict]:
    base = _families_dir(root, company)
    if not base.is_dir():
        return []
    families = []
    for folder in sorted(base.iterdir()):
        meta_path = folder / "meta.json"
        if not meta_path.is_file():
            continue
        meta = json.loads(meta_path.read_text())
        steps_path = folder / "steps.json"
        families.append({
            **meta,
            "label": meta.get("label") or folder.name,
            "dir": str(folder),
            "steps": json.loads(steps_path.read_text()) if steps_path.is_file() else [],
            "playbook": (folder / "playbook.md").read_text() if (folder / "playbook.md").is_file() else "",
        })
    return families


def find_family(root: Path, company: str, fingerprint: str) -> dict | None:
    for family in list_families(root, company):
        if family.get("fingerprint") == fingerprint:
            return family
    return None


def save_family(
    root: Path,
    company: str,
    label: str,
    fingerprint: str,
    fields: list[str],
    playbook: str,
    steps: list,
    source_title: str,
) -> Path:
    label = _unique_label(root, company, label, fingerprint)
    folder = _families_dir(root, company) / label
    folder.mkdir(parents=True, exist_ok=True)
    meta = {
        "label": label,
        "fingerprint": fingerprint,
        "fields": fields,
        "source_title": source_title,
        "company": company_slug(company),
    }
    (folder / "fingerprint.json").write_text(json.dumps({"fingerprint": fingerprint, "fields": fields}, indent=2))
    (folder / "playbook.md").write_text(playbook)
    (folder / "steps.json").write_text(json.dumps(steps, indent=2))
    (folder / "meta.json").write_text(json.dumps(meta, indent=2))
    return folder
