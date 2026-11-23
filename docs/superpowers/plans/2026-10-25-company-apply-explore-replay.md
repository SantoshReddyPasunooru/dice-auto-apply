# Company Apply Explore/Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** First Chime apply explores with a playbook and Playwright CLI; success compiles a company form family; later applicants with the same fingerprint replay JSON steps; failures pause on the Companies → company panel for markdown-only HITL.

**Architecture:** Python domain + graph worker under `automation/workflows/`. Node SQLite + REST is the control plane. Companies page shows families and a paused-thread editor (playbook, screenshot, error, Run). Browser driver is Playwright CLI only.

**Tech Stack:** Python 3.13, Playwright CLI, Express 5, SQLite, React/Vite.

## Global Constraints

- Playwright CLI only — not Playwright MCP.
- Workflows are company-specific (Chime first), then form-family by fingerprint — not ATS-wide, not per job token.
- Success is confirmation URL or thanks-for-applying copy. No manual “this worked” click.
- Human edits only the `.md` playbook. Run resumes the same thread.
- AI label is auto-saved; collisions become `swe-core-2`.
- Explore and HITL Run are headed; replay is headless.
- Compile target is `steps.json` plus one shared engine. No new Python file per family.
- Missing job URL or default resume: no browser; one dashboard line.
- Replay fingerprint mismatch: explore a new family; do not overwrite the old one.
- Do not write `applied` without a confirmation signal.

## Files

- Create: `automation/workflows/__init__.py`
- Create: `automation/workflows/fingerprint.py` — required-field hash
- Create: `automation/workflows/judge.py` — confirmation vs fail
- Create: `automation/workflows/playbook.py` — render/parse `humanajob.md`-style files
- Create: `automation/workflows/labels.py` — propose unique company slugs
- Create: `automation/workflows/family.py` — save/load families under `data/workflows/{company}/families/{label}/`
- Create: `automation/workflows/compile.py` — session actions → bound `steps.json`
- Create: `automation/workflows/engine.py` — execute steps against a page protocol
- Create: `automation/workflows/graph.py` — explore / replay / interrupt / resume
- Create: `automation/workflows/cli_actor.py` — Playwright CLI wrapper
- Modify: `automation/shared/paths.py` — `WORKFLOWS_DIR`
- Modify: `backend/src/db/schema.sql` — `company_form_families`, `company_apply_threads`
- Create: `backend/src/models/workflowModel.js`
- Create: `backend/src/services/workflowService.js`
- Modify: `backend/src/controllers/companyController.js`, `backend/src/routes/api.js`
- Create: `frontend/src/components/features/CompanyWorkflowPanel.jsx`
- Modify: `frontend/src/pages/CompaniesPage.jsx`, `frontend/src/styles/app.css`
- Test: `tests/test_workflow_*.py`, `backend/test/company-workflow.test.js`

## Tasks

### Task 1: Fingerprint + confirmation judge

**Files:**
- Create: `automation/workflows/fingerprint.py`
- Create: `automation/workflows/judge.py`
- Test: `tests/test_workflow_fingerprint.py`, `tests/test_workflow_judge.py`

**Interfaces:**
- Produces: `fingerprint_fields(labels: list[str]) -> list[str]`, `fingerprint_hash(labels: list[str]) -> str` (sha256, first 12 hex)
- Produces: `is_confirmation(url: str, title: str = "", body: str = "") -> bool`

- [ ] Tests first, then implement. Required labels are lowercased, stripped, sorted, joined with commas, hashed. Confirmation if URL contains `confirmation` or title/body matches the spec phrases.

### Task 2: Playbook + labels + family store

**Files:**
- Create: `automation/workflows/playbook.py`, `labels.py`, `family.py`
- Modify: `automation/shared/paths.py`
- Test: `tests/test_workflow_playbook.py`, `tests/test_workflow_family.py`

**Interfaces:**
- Produces: `render_playbook(job: dict, applicant: dict) -> str`
- Produces: `propose_label(company: str, title: str, fields: list[str], taken: set[str]) -> str`
- Produces: `save_family(root, company, label, fingerprint, fields, playbook, steps, source_title) -> Path`
- Produces: `find_family(root, company, fingerprint) -> dict | None`

- [ ] Tests first. Collision on an existing label with a different fingerprint yields `swe-core-2`. Same fingerprint returns the existing family.

### Task 3: Compiler + engine

**Files:**
- Create: `automation/workflows/compile.py`, `engine.py`
- Test: `tests/test_workflow_compile.py`, `tests/test_workflow_engine.py`

**Interfaces:**
- Produces: `compile_steps(actions: list[dict], applicant: dict) -> list[dict]`
- Produces: `run_steps(page, steps: list[dict], applicant: dict) -> None`

- [ ] Tests first. Literal applicant values become `profile.*` bindings. Engine fills/clicks/uploads via a page double.

### Task 4: Graph explore / replay / HITL resume

**Files:**
- Create: `automation/workflows/graph.py`, `cli_actor.py`
- Test: `tests/test_workflow_graph.py`

**Interfaces:**
- Produces: `run_graph(state: dict, actor) -> dict` with `status` in `applied|paused|failed`
- Produces: `resume_graph(state: dict, actor) -> dict`

- [ ] Tests first with a fake actor. Missing resume → `failed` without `actor.open`. Unknown fingerprint + confirmation → save family + `applied`. Fail → `paused` with playbook/error/screenshot. Resume after playbook edit → `applied`. Known fingerprint → replay, no playbook write. Replay field mismatch → new explore, old family unchanged.

### Task 5: SQLite + company workflow API

**Files:**
- Modify: `backend/src/db/schema.sql`
- Create: `backend/src/models/workflowModel.js`, `backend/src/services/workflowService.js`
- Modify: `backend/src/controllers/companyController.js`, `backend/src/routes/api.js`
- Test: `backend/test/company-workflow.test.js`, `backend/test/db-migration.test.js`

- [ ] Tables `company_form_families` and `company_apply_threads`. GET company detail (families + paused thread). PUT playbook. POST run resumes the same `thread_id`. Screenshot route for the error image.

### Task 6: Companies page HITL panel

**Files:**
- Create: `frontend/src/components/features/CompanyWorkflowPanel.jsx`
- Modify: `frontend/src/pages/CompaniesPage.jsx`, `frontend/src/styles/app.css`

- [ ] Clicking a company opens its panel: saved families, and if paused: editable `.md`, error screenshot, error text, Run. Run saves playbook then resumes. No “this worked” control.

### Task 7: Verify

- [ ] `pytest tests/test_workflow_*.py -q` and `node --test backend/test/company-workflow.test.js backend/test/db-migration.test.js`
- [ ] Browser: Companies → Chime panel shows empty families; seed a paused thread and confirm editor + Run + screenshot.
