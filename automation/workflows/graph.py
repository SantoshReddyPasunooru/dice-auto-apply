"""Explore a company form once, then replay the saved family."""
from __future__ import annotations

from pathlib import Path

from automation.workflows.compile import compile_steps, steps_from_labels
from automation.workflows.family import find_family, list_families, save_family
from automation.workflows.fingerprint import fingerprint_fields, fingerprint_hash
from automation.workflows.judge import is_confirmation
from automation.workflows.labels import propose_label
from automation.workflows.playbook import render_playbook


def run_graph(state: dict, actor) -> dict:
    job = state.get("job") or {}
    applicant = state.get("applicant") or {}
    if not job.get("job_url"):
        return _failed("Couldn't start company apply — job link is missing.")

    page = actor.open(job["job_url"], headed=True)
    labels = page.get("labels") or []
    digest = fingerprint_hash(labels)
    family = find_family(state["root"], state["company"], digest)
    if family:
        result = actor.replay(family.get("steps") or [], applicant, headed=False)
        result_digest = fingerprint_hash(result.get("labels") or [])
        if is_confirmation(result.get("url") or "", result.get("title") or "", result.get("body") or ""):
            return _applied(family["label"])
        if result_digest != digest:
            return _explore(state, actor, result.get("labels") or labels)
        return _paused(state, result, render_playbook(job, applicant))
    # No family yet — open headed and let the admin fill manually.
    return _record(state, actor, labels)


def resume_graph(state: dict, actor) -> dict:
    job = state.get("job") or {}
    if job.get("job_url"):
        actor.open(job["job_url"], headed=True)
    playbook = state.get("playbook") or render_playbook(job, state.get("applicant") or {})
    result = actor.apply(playbook, headed=True)
    if is_confirmation(result.get("url") or "", result.get("title") or "", result.get("body") or ""):
        return _save_success(state, result, result.get("labels") or [])
    return _paused(state, result, playbook)


def _record(state: dict, actor, initial_labels: list[str]) -> dict:
    """Wait for the admin to fill the form manually, then save the family.

    The browser is already open headed (from ``actor.open``).  We poll every
    8 s until the page shows a confirmation or the 30-minute timeout expires.
    Replay steps are derived from the *initial* ARIA field labels rather than
    a recorded action log, so they work for any customer profile.
    """
    job = state.get("job") or {}
    applicant = state.get("applicant") or {}
    thread_id = state.get("thread_id") or ""
    root = state.get("root") or ""
    signal_file = str(Path(root) / f"workflow-stop-{thread_id}") if thread_id and root else ""
    result = actor.wait_for_submission(signal_file=signal_file)
    if is_confirmation(result.get("url") or "", result.get("title") or "", result.get("body") or ""):
        fields = fingerprint_fields(initial_labels)
        digest = fingerprint_hash(initial_labels)
        taken = {item["label"] for item in list_families(state["root"], state["company"])}
        existing = find_family(state["root"], state["company"], digest)
        label = existing["label"] if existing else propose_label(
            state["company"], job.get("job_title") or "", fields, taken
        )
        steps = steps_from_labels(initial_labels)
        playbook = state.get("playbook") or render_playbook(job, applicant)
        save_family(
            state["root"], state["company"], label, digest, fields,
            playbook, steps, job.get("job_title") or "",
        )
        return _applied(label)
    playbook = render_playbook(job, applicant)
    return _paused(state, result, playbook)


def _explore(state: dict, actor, labels: list[str]) -> dict:
    job = state.get("job") or {}
    applicant = state.get("applicant") or {}
    playbook = state.get("playbook") or render_playbook(job, applicant)
    result = actor.apply(playbook, headed=True)
    if is_confirmation(result.get("url") or "", result.get("title") or "", result.get("body") or ""):
        return _save_success(state, result, result.get("labels") or labels)
    return _paused(state, result, playbook)


def _save_success(state: dict, result: dict, labels: list[str]) -> dict:
    applicant = state.get("applicant") or {}
    job = state.get("job") or {}
    fields = fingerprint_fields(labels)
    digest = fingerprint_hash(labels)
    taken = {item["label"] for item in list_families(state["root"], state["company"])}
    existing = find_family(state["root"], state["company"], digest)
    label = existing["label"] if existing else propose_label(
        state["company"], job.get("job_title") or "", fields, taken
    )
    steps = compile_steps(result.get("actions") or [], applicant)
    playbook = state.get("playbook") or render_playbook(job, applicant)
    save_family(
        state["root"],
        state["company"],
        label,
        digest,
        fields,
        playbook,
        steps,
        job.get("job_title") or "",
    )
    return _applied(label)


def _applied(label: str) -> dict:
    return {
        "status": "applied",
        "family_label": label,
        "error": "",
        "screenshot_path": "",
        "playbook": "",
    }


def _paused(state: dict, result: dict, playbook: str) -> dict:
    return {
        "status": "paused",
        "family_label": "",
        "error": result.get("error") or "Application was not confirmed.",
        "screenshot_path": result.get("screenshot") or "",
        "playbook": playbook,
        "thread_id": state.get("thread_id") or "",
    }


def _failed(message: str) -> dict:
    return {
        "status": "failed",
        "family_label": "",
        "error": message,
        "screenshot_path": "",
        "playbook": "",
    }
