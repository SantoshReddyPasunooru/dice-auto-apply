# Company Apply: Explore, HITL Playbook, Replay

## Goal

Turn a first successful apply at a company into a reusable workflow for the next applicant at that same company, without treating every Greenhouse board as the same form, and without one script per job URL.

The first Chime applicant is explored with an AI that drives Playwright CLI from a generated `.md` playbook. If that run fails, a human edits only that playbook on the Companies page for Chime, then presses Run. After a confirmation page, the system auto-saves a named Chime form family. Later Chime applicants with the same form skip the AI and replay compiled JSON steps.

This spec is the pipeline. Chime is the first company. Other companies use the same shape under `workflows/{company}/`.

## Design summary

Approach chosen: a Python **LangGraph** worker beside existing `automation/`, with the Node dashboard as the control plane. Tools are **Playwright CLI** commands, not Playwright MCP.

Two machines share SQLite:

1. **Explorer** — first applicant on an unseen Chime form family. Writes a playbook, acts with the CLI in a headed browser, pauses for markdown edits on failure.
2. **Replayer** — later applicant whose live form fingerprint matches a saved family. Headless. No LLM except binding profile fields. No playbook editor.

Compile target is a **JSON step list** plus one shared Chime/Greenhouse engine. Not a new Python file per family.

## Pipeline

```
job row (jobs.job_url, company, title)
        │
        ▼
applicant (profiles + resumes.default_resume)
        │
        ▼
open apply page (headed if explore / HITL; headless if replay)
        │
        ▼
form fingerprint of required questions
        │
        ├─ known Chime family  → replay steps.json → judge
        │
        └─ unknown fingerprint → write playbook.md → AI + Playwright CLI
                                      │
                                      ▼
                                 judge confirmation
                                      │
                         fail ────────┴──────── success
                          │                      │
                          ▼                      ▼
                   interrupt (pause)      AI proposes label
                   Companies → Chime      auto-save family
                   show md + screenshot   update jobs / company_jobs
                   + error                end
                          │
                          ▼
                   human edits .md only
                   Run = resume same thread at act
                          │
                          └──────────► judge again
```

A job token URL is an input. It is never the workflow id.

## Success and failure

**Success** (no manual “this worked” click): after Submit, the page is a confirmation screen.

Either signal is enough:

- URL contains `confirmation`, or
- title or visible body matches, case-insensitive: `thank you for applying`, `thanks for your interest`, `thanks for applying`, `application received`, `we've received your application`, `we have received your application`

On success: screenshot the confirmation page, compile, auto-save the family (explore only), set `jobs.status` and `company_jobs.status` to `applied`, end the thread.

**Failure**: Submit leaves the form, validation/captcha/error banner, timeout, or confirmation phrases never appear. Screenshot the last page. Interrupt. Do not write or overwrite a family.

Replay that hits a missing/extra required field versus the saved fingerprint is a failure of that replay, not a silent patch. Start a new explore thread for that fingerprint.

## Form families (Chime)

Cache key is **company + form fingerprint**, not ATS-only and not posting token.

**Fingerprint:** lowercase, stripped labels of every required question and required checkbox on the apply form after Apply is open, sorted, joined, SHA-256, first 12 hex chars. Example field list:

`consent, country, disability, email, first_name, how_did_you_hear, last_name, linkedin, ...`

Same fingerprint → same family → Replayer. New fingerprint → Explorer → new family.

Job title is a hint for the label only. Two “Software Engineer” reqs with different required questions are two families. Two titles with the same questions stay one family.

**Label:** after first success, the LLM proposes a short slug from job title + fingerprint field list, scoped to that company (`swe-core`, `intern`). Save it immediately. Do not pause for a name. If `swe-core` already exists on Chime for a different fingerprint, use `swe-core-2` or a more specific slug. The fingerprint never changes. A later dashboard rename updates `meta.json` and the DB pointer only.

Failed explores do not create a family.

## Artifacts

```text
workflows/chime/families/swe-core/
  fingerprint.json    # lock (field list + hash)
  playbook.md         # human-edited source during explore / HITL
  steps.json          # compiled replay
  meta.json           # label, source title, created_at
```

Shared module `automation/workflows/engine.py` (Chime/Greenhouse hands): attach resume, React Select click → type → option, consent checkbox, submit, confirmation phrases. Family JSON only lists steps and profile bindings (`profile.email`, `profile.resume_path`).

Playbook shape matches `humanajob.md`: job URL, applicant fields, resume path, numbered steps from start to submit. Explorer generates it in step 3. HITL edits that same file.

`steps.json` is compiled only from a successful session (CLI “Ran Playwright code” / recording plus playbook bindings). Values like `Santosh` become `profile.first_name`.

## LangGraph worker

Python worker next to `automation/`. Checkpointer: SQLite. One `thread_id` per explore or replay attempt: `{company}:{job_id}:{profile_id}:{run_id}`.

Nodes: `load_job` → `load_applicant` → `open_form` → `fingerprint` → `route` → (`write_playbook` → `act` | `replay`) → `judge` → (`interrupt` | `compile` → `update_db`).

**Act tools (Explorer only):** `playwright_cli`, `read_playbook`, `patch_playbook`, `read_snapshot`, `screenshot`. No Playwright MCP. The agent may write or patch the playbook only while the thread is `running`. After `interrupt()`, only the dashboard editor changes the file until Run.

**Browser:** headed for explore and for HITL Run. Headless for replay. Playwright CLI session name equals `thread_id` so a paused explore keeps the same headed window when possible. If the daemon is gone, Run re-opens headed and continues from the playbook (not from a stale snapshot ref).

**HITL:** `interrupt()` on judge-fail. State keeps playbook path, last screenshot path, last error string. Resume is the Companies **Run** button: persist the edited markdown, `Command(resume=...)` into `act`. Same thread. Not a new job enqueue.

## Dashboard (Companies → that company)

Existing Companies list, Start, and job table stay for bulk search/apply.

A company (Chime) has a detail panel:

- Saved families (label, fingerprint, last used) as read-only once they exist.
- When a thread is paused: **current `.md` editor**, **error screenshot**, **error text**, **Run**.

Human intervention is only the playbook. No locator picker, no “this worked”, no label approval.

Run on a paused Chime thread saves the markdown and resumes that thread. It does not start a new company-search run.

## Database

Use existing `jobs`, `profiles`, `resumes`, `company_jobs`, `service_runs`. Add what those tables cannot store:

- `company_form_families`: `company_name`, `label`, `fingerprint`, `playbook_path`, `steps_path`, `created_at`, `updated_at`. Unique `(company_name, fingerprint)`. Unique `(company_name, label)`.
- `company_apply_threads`: `thread_id`, `company_name`, `job_id`, `profile_id`, `mode` (`explore`|`replay`), `status` (`running`|`paused`|`applied`|`failed`), `error_text`, `screenshot_path`, `playbook_path`, `family_label`.

On success, `jobs.status` and `company_jobs.status` are `applied`. On pause, `service_runs.status` is `paused` so the Chime panel can find the live thread.

Step 1 reads `jobs.job_url` (and company/title). Step 2 reads that job’s `profile_id` / email and `resumes.default_resume`. The teacher applicant is whoever owns that job row.

## Out of scope

- Playwright MCP Inspector or FastMCP as the browser driver.
- One compiled workflow for all Greenhouse companies.
- One Chime script that ignores form differences.
- Manual success confirmation.
- Human edits to `steps.json` or engine Python as the normal fix path.
- Temporal / Inngest. Add only if pause-across-machine-reboot becomes required.
- Multi-agent “teams” (CrewAI/AutoGen) as the orchestrator.

## Fail-closed

- No job URL or no default resume: do not open a browser. Surface one dashboard line.
- Replay fingerprint mismatch: do not force `steps.json`. Explore instead.
- Judge cannot see confirmation: pause (explore) or mark replay failed and explore the new fingerprint. Never write `applied` without a confirmation signal.
- Agent must not overwrite an existing family’s `steps.json` except after a new confirmation on that same fingerprint (HITL success on the paused explore).
