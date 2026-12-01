"""Discover configuration names without reading or copying secret values."""

import re
from pathlib import Path
from typing import Iterable, List, Dict


ENV_NAME = re.compile(r"^[A-Z][A-Z0-9_]+$")
PROCESS_ENV = re.compile(r"process\.env\.([A-Z][A-Z0-9_]*)")
PYTHON_ENV = re.compile(r"(?:os\.environ(?:\.get)?|environ\.get)\(\s*[\"']([A-Z][A-Z0-9_]*)")


def _add(found, name, source, secret):
    if ENV_NAME.match(name):
        found.setdefault(name, {"name": name, "sources": set(), "secret": False})
        found[name]["sources"].add(source)
        found[name]["secret"] = found[name]["secret"] or secret


def _secret_name(name):
    return bool(re.search(r"(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|COOKIE|AUTH)", name, re.I))


def scan_files(paths: Iterable[Path]) -> List[Dict[str, object]]:
    found = {}
    for path in paths:
        if not path.exists() or not path.is_file():
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        source = str(path)
        for line in text.splitlines():
            match = re.match(r"\s*([A-Z][A-Z0-9_]*)\s*=", line)
            if match:
                _add(found, match.group(1), source, _secret_name(match.group(1)))
        for match in PROCESS_ENV.finditer(text):
            _add(found, match.group(1), source, _secret_name(match.group(1)))
        for match in PYTHON_ENV.finditer(text):
            _add(found, match.group(1), source, _secret_name(match.group(1)))
    return [{"name": key, "sources": sorted(value["sources"]), "secret": value["secret"]} for key, value in sorted(found.items())]


def repo_inventory(repo_root):
    root = Path(repo_root)
    files = [root / ".env.example", root / "requirements.txt"]
    files.extend((root / "backend").glob("src/**/*.js"))
    files.extend((root / "automation").glob("**/*.py"))
    return scan_files(files)
