"""Drive explore/replay through Playwright CLI, not MCP.

Teacher → Explorer flow  (admin manually applies once):
  actor.open(url, headed=True)          → opens Chrome, returns page state
  actor.apply(playbook, headed=True)    → fills form from playbook, returns action stream
  _save_success → compile_steps(actions, applicant) → steps.json

Student → Replayer flow  (bot runs for each customer):
  actor.open(url, headed=False)         → headless
  actor.replay(steps, applicant)        → engine.run_steps with profile substitution
"""
from __future__ import annotations

import re
import subprocess
import tempfile
import time
from pathlib import Path

# Resolve relative snapshot paths that playwright-cli emits (e.g. ".playwright-cli/page-*.yml")
_PROJECT_ROOT = Path(__file__).parent.parent.parent


# ── Low-level CLI wrapper ─────────────────────────────────────────────────────

def _run(
    args: list[str],
    session: str | None = None,
    timeout: int = 10,
) -> subprocess.CompletedProcess:
    """Run one playwright-cli command with an optional session prefix.

    Killing playwright-cli after ``timeout`` seconds is safe — the daemon
    process keeps running and the next call reconnects to the same session.
    Mirrors the legacy _wd_wait_ready "best-effort networkidle" pattern.
    """
    cmd = ["playwright-cli"]
    if session:
        cmd.append(f"-s={session}")
    cmd.extend(args)
    try:
        return subprocess.run(
            cmd,
            check=False,
            text=True,
            capture_output=True,
            timeout=timeout,
            cwd=str(_PROJECT_ROOT),
        )
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(cmd, -1, stdout="", stderr="timeout")


def _read_snapshot(result: subprocess.CompletedProcess) -> str:
    """Return ARIA snapshot text from a playwright-cli result.

    playwright-cli may write the tree to a file and print ``[Snapshot](path)``
    in stdout.  We resolve relative paths against the project root.
    """
    stdout = result.stdout or ""
    marked = re.search(r'\[Snapshot\]\(([^)]+)\)', stdout)
    if marked:
        raw = marked.group(1)
        p = Path(raw) if Path(raw).is_absolute() else _PROJECT_ROOT / raw
        if p.is_file():
            return p.read_text(encoding="utf-8")
    return stdout


def _page_info(result: subprocess.CompletedProcess) -> dict:
    """Extract URL and title from playwright-cli stdout."""
    stdout = result.stdout or ""
    url_m = re.search(r'Page URL:\s*(\S+)', stdout, re.IGNORECASE)
    title_m = re.search(r'Page Title:\s*(.+)', stdout, re.IGNORECASE)
    return {
        "url": url_m.group(1).strip() if url_m else "",
        "title": title_m.group(1).strip() if title_m else "",
    }


# ── ARIA tree helpers ─────────────────────────────────────────────────────────

_ROLE_RE = re.compile(
    r'(textbox|combobox|checkbox|button|searchbox) "([^"]*)"[^\n]*\[ref=([^\]]+)\]',
    re.IGNORECASE,
)


def _extract_labels(tree: str) -> list[str]:
    """Return form-control labels (textbox / combobox / checkbox) from snapshot."""
    return [
        m.group(2)
        for m in _ROLE_RE.finditer(tree)
        if m.group(1).lower() in ("textbox", "combobox", "checkbox")
    ]


def _normalize(text: str) -> str:
    return re.sub(r'[*:\s]+', ' ', (text or "").lower()).strip()


def _find_control(tree: str, label: str, role: str | None = None) -> dict | None:
    """Fuzzy-find a control by label (and optional role) in an ARIA snapshot."""
    wanted = _normalize(label)
    for m in _ROLE_RE.finditer(tree):
        ctrl_role = m.group(1).lower()
        if role and ctrl_role != role.lower():
            continue
        name = _normalize(m.group(2))
        if name == wanted or name in wanted or wanted in name:
            return {"role": ctrl_role, "name": m.group(2), "ref": m.group(3)}
    return None


# ── Playbook parsing ──────────────────────────────────────────────────────────

_SKIP_RE = re.compile(
    r'^(open the url|scroll|submit|enter manually|dropbox|google drive'
    r'|toggle flyout|clear selections|autofill my application)',
    re.IGNORECASE,
)
_ACTION_WORD_RE = re.compile(
    r'^(fill|select|check|uncheck|attach|click)$', re.IGNORECASE,
)
_TEMPLATE_RE = re.compile(
    r'\{\{(?:hitl|profile\.[a-z0-9_]+)\}\}', re.IGNORECASE,
)
_THREE_PART_RE = re.compile(
    r'^(.+?)\s+-\s+(fill|select|check|uncheck|attach|click)\s+-\s*(.*)$',
    re.IGNORECASE,
)
_TWO_PART_RE = re.compile(r'^(.+?)\s+-\s+(.+)$')


def _parse_playbook(playbook: str) -> list[dict]:
    """Parse a markdown playbook into ``{label, value, action}`` dicts.

    Skips:
    * Heading lines (# …)
    * Numbered step lines (1. Open the URL …)
    * Template placeholders (``{{profile.email}}``, ``{{hitl}}``)
    * Known skip-keywords (Open the URL, Scroll, Submit …)
    """
    out: list[dict] = []
    for raw in (playbook or "").splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or re.match(r'^\d+\.', line):
            continue
        if _SKIP_RE.match(line):
            continue
        m = _THREE_PART_RE.match(line) or _TWO_PART_RE.match(line)
        if not m:
            continue
        label = re.sub(r'\*+$', '', m.group(1)).rstrip(':').strip()
        if not label or _SKIP_RE.match(label):
            continue
        action_word = m.group(2).lower() if _ACTION_WORD_RE.match(m.group(2) or '') else ''
        value = (m.group(3) if action_word else m.group(2) or '').strip()
        if not value or _TEMPLATE_RE.search(value):
            continue
        attach = action_word == 'attach' or bool(
            re.search(r'\battach\s+-\s+', line, re.IGNORECASE)
        )
        action = (
            'attach' if attach
            else 'select' if action_word == 'select'
            else 'check' if action_word in ('check', 'uncheck')
            else 'fill'
        )
        out.append({'label': label, 'value': value, 'action': action})
    return out


# ── _CliPage — page protocol that engine.run_steps expects ───────────────────

class _CliPage:
    """Page adapter: maps fill/click/upload/check to playwright-cli calls."""

    def __init__(self, session: str):
        self._session = session

    # engine.py calls these four methods

    def fill(self, role: str, name: str, value: str) -> None:
        tree = self._snapshot()
        ctrl = _find_control(tree, name, role=role or None)
        if not ctrl:
            return
        if ctrl["role"] == "combobox":
            _fill_combobox(self._session, ctrl, value)
        else:
            _run(["fill", ctrl["ref"], value], session=self._session)

    def click(self, role: str, name: str) -> None:
        tree = self._snapshot()
        ctrl = _find_control(tree, name, role=role or None)
        if ctrl:
            _run(["click", ctrl["ref"]], session=self._session)

    def upload(self, name: str, path: str) -> None:
        tree = self._snapshot()
        attach_btn = _find_control(tree, "Attach", role="button")
        if attach_btn:
            _run(["click", attach_btn["ref"]], session=self._session)
            time.sleep(0.5)
        _run(["upload", path], session=self._session)

    def check(self, name: str) -> None:
        tree = self._snapshot()
        ctrl = _find_control(tree, name, role="checkbox")
        if ctrl:
            _run(["check", ctrl["ref"]], session=self._session)

    def _snapshot(self) -> str:
        r = _run(["snapshot"], session=self._session, timeout=12)
        return _read_snapshot(r)


def _fill_combobox(session: str, ctrl: dict, value: str) -> None:
    """Click-open a combobox, type to filter, confirm with Enter."""
    _run(["click", ctrl["ref"]], session=session)
    time.sleep(0.5)
    _run(["type", value], session=session)
    time.sleep(1.0)
    _run(["press", "ArrowDown"], session=session)
    time.sleep(0.3)
    _run(["press", "Enter"], session=session)


# ── CliActor ──────────────────────────────────────────────────────────────────

class CliActor:
    """Drives a playwright-cli session.

    Used by graph.run_graph / graph.resume_graph as the ``actor`` argument.
    """

    def __init__(self, session: str | None = None):
        self._session = session or f"workflow-{int(time.time() * 1000)}"

    # ── open ──────────────────────────────────────────────────────────────────

    def open(self, url: str, headed: bool = True) -> dict:
        """Open URL in browser, wait for page to settle.

        Returns ``{url, title, body, labels}``.
        """
        args = ["open", url, *(["--headed"] if headed else [])]
        _run(args, session=self._session, timeout=30)
        time.sleep(3)  # Let JS-heavy SPAs fire their initial XHR burst
        snap = _run(["snapshot"], session=self._session, timeout=12)
        tree = _read_snapshot(snap)
        info = _page_info(snap)
        return {
            "url": info["url"],
            "title": info["title"],
            "body": tree,
            "labels": _extract_labels(tree),
        }

    # ── apply ─────────────────────────────────────────────────────────────────

    def apply(self, playbook: str, headed: bool = True) -> dict:
        """Fill the form from playbook instructions (teacher / explorer step).

        Parses the playbook, drives playwright-cli to fill each field, and
        records every action so ``compile_steps`` can turn them into
        profile-bound ``steps.json``.

        Returns ``{url, title, body, labels, actions, screenshot, error}``.
        """
        answers = _parse_playbook(playbook)
        actions: list[dict] = []
        error = ""

        # Wait for at least one form control to appear
        tree = self._wait_for_form()

        for answer in answers:
            label, value, action = answer["label"], answer["value"], answer["action"]

            if action == "attach":
                btn = _find_control(tree, "Attach", role="button")
                if btn:
                    _run(["click", btn["ref"]], session=self._session)
                    time.sleep(0.5)
                    _run(["upload", value], session=self._session)
                    actions.append({"op": "upload", "name": label, "value": value})

            elif action == "check":
                ctrl = _find_control(tree, label, role="checkbox")
                if ctrl:
                    _run(["check", ctrl["ref"]], session=self._session)
                    actions.append({"op": "check", "name": label})

            else:  # fill / select
                ctrl = _find_control(tree, label)
                if ctrl:
                    if ctrl["role"] == "combobox":
                        _fill_combobox(self._session, ctrl, value)
                    else:
                        _run(["fill", ctrl["ref"], value], session=self._session)
                    actions.append({
                        "op": "fill",
                        "role": ctrl["role"],
                        "name": label,
                        "value": value,
                    })

        # Click the submit / apply button
        tree = self._snapshot_tree()
        submit = (
            _find_control(tree, "Submit application", role="button")
            or _find_control(tree, "Submit", role="button")
            or _find_control(tree, "Apply", role="button")
        )
        if submit:
            _run(["click", submit["ref"]], session=self._session)
            actions.append({"op": "click", "role": "button", "name": submit["name"]})

        screenshot = self._screenshot()
        time.sleep(1)
        final = _run(["snapshot"], session=self._session, timeout=12)
        tree = _read_snapshot(final)
        info = _page_info(final)

        return {
            "url": info["url"],
            "title": info["title"],
            "body": tree,
            "labels": _extract_labels(tree),
            "actions": actions,
            "screenshot": screenshot,
            "error": error,
        }

    # ── replay ────────────────────────────────────────────────────────────────

    def replay(self, steps: list[dict], applicant: dict, headed: bool = False) -> dict:
        """Replay compiled steps with profile substitution (student path).

        Uses ``engine.run_steps`` with a playwright-cli-backed page object so
        ``profile.email`` → actual customer email, etc.

        Returns ``{url, title, body, labels, actions, screenshot, error}``.
        """
        from automation.workflows.engine import run_steps  # avoid circular import

        page = _CliPage(self._session)
        error = ""
        try:
            run_steps(page, steps, applicant)
        except Exception as exc:
            error = str(exc)

        screenshot = self._screenshot()
        time.sleep(1)
        final = _run(["snapshot"], session=self._session, timeout=12)
        tree = _read_snapshot(final)
        info = _page_info(final)

        return {
            "url": info["url"],
            "title": info["title"],
            "body": tree,
            "labels": _extract_labels(tree),
            "actions": [],
            "screenshot": screenshot,
            "error": error,
        }

    # ── helpers ───────────────────────────────────────────────────────────────

    def _snapshot_tree(self) -> str:
        r = _run(["snapshot"], session=self._session, timeout=12)
        return _read_snapshot(r)

    def _wait_for_form(self, max_attempts: int = 12) -> str:
        """Poll until the ARIA tree contains at least one form control."""
        for _ in range(max_attempts):
            tree = self._snapshot_tree()
            if re.search(r'(?:textbox|combobox|checkbox) ', tree, re.IGNORECASE):
                return tree
            time.sleep(0.5)
        return self._snapshot_tree()

    def _screenshot(self) -> str:
        """Take a screenshot and return the file path (empty string on failure)."""
        fd, path = tempfile.mkstemp(suffix=".png", prefix="workflow-")
        import os
        os.close(fd)
        _run(["screenshot", path], session=self._session, timeout=8)
        return path if Path(path).exists() else ""

    def wait_for_submission(self, timeout_s: int = 1800, signal_file: str = "") -> dict:
        """Keep the headed browser open; poll every 3 s for a stop signal or confirmation.

        ``signal_file`` — path to a file that the backend creates when the admin
        clicks "Stop Recording".  When the file exists Python reads the current
        page state, deletes the file, and returns regardless of whether the page
        shows a confirmation.  The caller in ``_record`` then decides whether to
        save the family (confirmed) or return paused (not confirmed).
        """
        from automation.workflows.judge import is_confirmation as _is_conf
        _sig = Path(signal_file) if signal_file else None
        deadline = time.time() + timeout_s
        last: dict = {
            "url": "", "title": "", "body": "", "labels": [],
            "actions": [], "screenshot": "", "error": "",
        }
        while time.time() < deadline:
            time.sleep(3)
            stop_requested = bool(_sig and _sig.exists())
            snap = _run(["snapshot"], session=self._session, timeout=12)
            tree = _read_snapshot(snap)
            info = _page_info(snap)
            last = {
                "url":      info.get("url", ""),
                "title":    info.get("title", ""),
                "body":     tree,
                "labels":   _extract_labels(tree),
                "actions":  [],
                "screenshot": "",
                "error":    "",
            }
            if stop_requested:
                try:
                    _sig.unlink()
                except Exception:
                    pass
                last["screenshot"] = self._screenshot()
                return last
            if _is_conf(last["url"], last["title"], tree):
                last["screenshot"] = self._screenshot()
                return last
        last["screenshot"] = self._screenshot()
        last["error"] = "Timed out waiting for form submission."
        return last

    def upload_file(self, file_path: str) -> None:
        """Programmatically set a file on the active file-input in the browser.

        Runs ``playwright-cli upload <file_path>`` which calls
        ``page.setInputFiles`` / handles an open file-chooser — bypassing the
        OS dialog that headed browsers often block.
        """
        _run(["upload", file_path], session=self._session, timeout=15)

    def close(self) -> None:
        """Close browser and delete session data."""
        _run(["close"], session=self._session, timeout=8)
        _run(["delete-data"], session=self._session, timeout=8)
