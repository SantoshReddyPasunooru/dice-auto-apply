# Plan — Independent tabs (Phase 1, fifth spec)

This folder is **Subphase 5 only**: for each checked eligible customer on Pick customers, open one independent headed Chrome tab that fills this job's form from that customer's saved data. Tabs run in parallel. Each tab is isolated — filling one customer does not affect another. No auto-Submit. No leftover-field review UI (that is Phase 1.6). No applied / skipped record (Phase 1.7).

The UI is for an **ESL, non-coder admin**. Plain words. One button to start everything. One status row per customer.

Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md), [specs/roadmap.md](../roadmap.md). React + Node + SQLite. Headed Playwright via the existing `openPage` / `replayBoundForm` / `formReplay.js` machinery. No Redis. No LangGraph. Do not auto-Submit. Do not edit the frozen explore/replay spec.

Independence: this feature owns the `apply_runs` table, the `POST /api/apply-runs/start` and related endpoints, and the Apply runs section on Company apply home. It **must** change two other features:

1. **Pick customers** ([2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/plan.md)) — enable **Start apply** when ≥ 1 eligible customer is checked. Update that folder's `plan.md`, `requirements.md`, and `validation.md` first, then the page code.
2. **Company apply home** ([2026-10-26-company-apply](../2026-10-26-company-apply/plan.md)) — add **Apply runs** section (today's runs, status, focus button). Update that folder's spec first, then the page code.

Do not reshape Profiles, Fill with AI, Optimize resume, or Dice. Do not store run state on `job_links`, `job_picks`, or `job_resume_preps`. Do not open Chrome from Pick customers for fill — that page already opened Chrome once to read questions.

---

## UI for customers, ESL, high volume

1. Copy: "Start apply for N customers." Never "spawn thread", "run ID", or "worker".
2. While a run is **Opening**: spinner row — "Opening Chrome for {name}…"
3. While **Filling**: "Filling {name}'s form…"
4. When **Ready to review**: "Ready — {name}. Open to review." Button: **Open**. The admin clicks Submit on that page; the product never submits for them.
5. When **Done** (tab closed): "{name} — Done."
6. When **Error**: "{name} — Could not fill. Try again." Button: **Try again** (re-queues just that customer).
7. **Stop** (×) on any in-progress row cancels that customer's run only.
8. Count: "3 runs today" at the top. Compact rows. No run IDs, no CDP URLs, no stack traces.

---

## 1. New SQLite table: `apply_runs`

```sql
CREATE TABLE IF NOT EXISTS apply_runs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  job_url    TEXT    NOT NULL,
  job_title  TEXT,
  company    TEXT,
  email      TEXT    NOT NULL,
  name       TEXT,
  status     TEXT    NOT NULL DEFAULT 'opening',
  error      TEXT,
  session_id TEXT    UNIQUE,
  started_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS apply_runs_job ON apply_runs (job_url);
CREATE INDEX IF NOT EXISTS apply_runs_date ON apply_runs (started_at);
```

**Status values:** `opening | filling | waiting | done | error | stopped`

`session_id` is the unique key used to look up the headed Playwright session in `formReplay.js`. Value: `company-apply::${job_url}::${email}::${id}`.

**`applyRunModel.js`** (new, in `backend/src/models/`):
- `insertRun(job_url, job_title, company, email, name)` → returns id + session_id
- `updateRun(id, { status, error })` → updates status + updated_at
- `getRunBySession(session_id)` → single row
- `listRuns(job_url, date?)` → rows for that job, newest first, filtered to date (default today)
- `listActiveRuns()` → rows with status in `opening | filling | waiting`

**Migration:** add to `migrateSchema()` in `database.js` — one `CREATE TABLE IF NOT EXISTS` guard is enough since this is a new table.

---

## 2. Apply runs API

New controller: `backend/src/controllers/applyRunController.js`

### `POST /api/apply-runs/start`

Body: `{ url, emails[] }`

1. `requireAdmin(user)`
2. `requireSavedJob(url)` — same as job-picks (400 if not in catalog)
3. For each email: verify customer exists and is currently eligible for this job (re-run `isEligible` from job-picks service). Reject ineligible with 400.
4. For each email: call `applyRunModel.insertRun(...)` → get `id` + `session_id`.
5. For each run: call `launchRun(run, job, person)` as a fire-and-forget async function. Do not await it; return the created run rows to the caller immediately (202).
6. Return `{ runs: [...] }` with the new rows.

`launchRun(run, job, person)` (internal, in `applyRunService.js`):
```
1. updateRun(id, { status: 'opening' })
2. const passport = attachPassport(person)          // existing helper
3. const resumeText = extractResumeText(person)     // existing helper
4. const answers = answersFor(person.id)            // existing helper
5. const questions = storedQuestions(job.url)       // from job-picks model
6. const playbookCtx = bindQuestions(questions, person)
7. const page = await openPage(job.url, { session: session_id })
8. updateRun(id, { status: 'filling' })
9. await replayBoundForm(page, playbookCtx, { submit: false })
10. updateRun(id, { status: 'waiting' })
```

If any step throws: `updateRun(id, { status: 'error', error: err.message })`. Never close the tab automatically — leave it open so the admin can see what happened.

`openPage` and `replayBoundForm` are the existing Playwright session helpers in `formReplay.js` / `playwrightCli.js`. Each call gets a unique `session_id` so sessions never share state.

### `GET /api/apply-runs?url=&date=`

Returns `{ runs: [...] }` for that job URL on that date (default today). Used by both the Pick customers page and the Apply runs section on Company apply home.

### `POST /api/apply-runs/:id/stop`

1. `requireAdmin(user)`
2. `getRunById(id)` — 404 if missing
3. Try to close the headed session: `closeHeadedSession(run.session_id)` — ignore errors (tab may already be gone)
4. `updateRun(id, { status: 'stopped' })`
5. Return `{ ok: true }`

### `POST /api/apply-runs/:id/focus`

1. `requireAdmin(user)`
2. `getRunById(id)` — 404 if missing
3. `focusHeadedSession(run.session_id)` — bring the headed tab to the front (new helper in `playwrightCli.js`, uses CDP `Target.activateTarget`)
4. Return `{ ok: true }`

### `POST /api/apply-runs/:id/retry`

1. `requireAdmin(user)`
2. `getRunById(id)` — 404 if missing; 400 if not in `error` or `stopped`
3. Create a new run row for the same job + customer, launch it. Return the new row.

Add routes to `api.js`:
```
api.post('/apply-runs/start', applyRunController.start);
api.get('/apply-runs', applyRunController.list);
api.post('/apply-runs/:id/stop', applyRunController.stop);
api.post('/apply-runs/:id/focus', applyRunController.focus);
api.post('/apply-runs/:id/retry', applyRunController.retry);
```

---

## 3. Pick customers — enable Start apply

Update `CompanyApplyCustomersPage.jsx`:

- **Start apply** button is `disabled` when `pickedCount === 0` or `!readyList`.
- When `pickedCount > 0` and `readyList`: button is enabled. Label: `Start apply for ${pickedCount} customer${pickedCount === 1 ? '' : 's'}`.
- On click: `POST /api/apply-runs/start` with `{ url: jobUrl, emails: pickedEmails }`. On success, navigate to `/companies` (Company apply home where the runs section is).
- Helper below button (replaces the current "Apply starts in a later step"): **"This job is ready. Click Start apply to open Chrome for each customer."** When nothing is picked: **"Check at least one eligible customer to start."**

Update Pick customers `plan.md`, `requirements.md`, `validation.md` to reflect that Start apply is now live. Mark the `<placeholder id="subphase-3-independent-tabs">` block as done.

---

## 4. Company apply home — Apply runs section

Update `CompanyApplyPage.jsx` (or whatever the `/companies` home is):

Add a **Today's runs** card below Today's jobs. Polls `GET /api/apply-runs?url=` for all active runs across all jobs (no URL filter when on the home page). Default: today. Day picker for past dates.

Each row (compact, one line):
- **Customer name** · **Job title** (truncated) · **Status badge**
- If status is `opening` or `filling`: spinner. If `waiting`: **Open** button (calls focus then navigates to the headed tab URL). If `error`: **Try again** button. If `done` or `stopped`: muted row.
- **×** stop button for `opening`, `filling`, `waiting` rows.

Count line: "N run{s} today". No run IDs.

Poll interval: 3 seconds while any run is in `opening | filling`. Stop polling once all visible runs are in `waiting | done | error | stopped`.

Update company-apply `plan.md`, `requirements.md`, `validation.md`.

---

## 5. `applyRunService.js` — isolation guarantees

Key constraints to enforce in `launchRun`:
- **No shared passport state.** Call `attachPassport(person)` fresh per run. Never share a `passport` object between runs.
- **No shared page.** Each `openPage(url, { session })` call gets a unique `session_id`. Sessions in `formReplay.js` are keyed by session string — unique string = isolated session.
- **No shared answer cache.** Call `answersFor(person.id)` per run.
- If two runs for the same job start at the same time: they get different session IDs and different browser contexts. They may open tabs in the same headed Chrome instance (same CDP endpoint) but on different pages. This is acceptable — the company form is stateless per page load.

---

## 6. Check and stop

1. Walk [validation.md](validation.md) as a non-coder would.
2. Confirm: two customers checked → two headed tabs open and fill simultaneously → each shows the correct customer's name and answers → closing one does not affect the other.
3. Confirm: **Stop** on one run closes only that tab and marks it stopped; the other keeps running.
4. Confirm: no auto-Submit on any tab.
5. Confirm: the form opens filled (or partially filled) and the tab stays open for the admin.
6. Stop. Do not implement leftover-field review (Phase 1.6), applied/skipped flags (Phase 1.7), or Dice.
