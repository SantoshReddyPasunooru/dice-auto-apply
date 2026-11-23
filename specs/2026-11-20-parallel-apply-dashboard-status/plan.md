# Plan — Parallel apply with per-customer queue and Dashboard status

This is an iteration on [2026-10-28-independent-tabs](../2026-10-28-independent-tabs/plan.md), not a replacement. That spec's `apply_runs` table, start/stop/focus/retry endpoints, and per-customer isolation guarantees stay as they are. This plan adds a per-customer queue (so a second job for a customer who's already applying waits its turn instead of being rejected), closes the one across-customers gap (picking requires a dedicated Chrome profile), and retroactively documents the Dashboard page (shipped this session, ahead of its own spec).

Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md), [specs/roadmap.md](../roadmap.md). Same stack as everything else here — React + Node + SQLite, headed Playwright, no new infrastructure.

## Independence — features this touches

Per the roadmap's "stop and name it" rule, this plan touches two other features' own specs, which must be updated alongside them before their code changes:

1. **Pick customers** ([2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/plan.md)) — the eligibility rule that decides whether a customer's checkbox can be checked must also require a dedicated Chrome profile. Update that spec's requirements/validation to state the Chrome-profile condition explicitly before changing `jobPickService.js`'s eligibility function.
2. **Independent tabs** ([2026-10-28-independent-tabs](../2026-10-28-independent-tabs/plan.md)) — starting a job for a customer with an existing unclosed run currently **errors**; this plan changes that to **queue** instead. Update that spec's requirements/validation to document the new `queued` status and promotion rule before changing `applyRunService.js` / `stageOneService.js`.

Do not reshape Profiles, Fill with AI, Optimize resume, Chrome setup, or the Workday flow's own internal 2-worker cap — untouched by this plan.

---

## 1. New run status: `queued`

Add `queued` to the `apply_runs.status` enum (alongside the existing `opening, filling, logging_in, awaiting_auth, needs_input, needs_signup, waiting, error, stopped`). A `queued` row has no forked worker, no browser session, no `tab_index` yet — it is just a record of "this customer + this job is next in line."

## 2. Replace the "already has a task" rejection with queueing

Today, both `startRuns` (legacy) and `startStageOne` (Workday) check `listUnclosedRuns()` for the customer and throw `'This customer already has a task...'` if anything is found. Change this in both places:

- If the customer has no unclosed run: behave exactly as today (launch immediately).
- If the customer has an unclosed run: instead of throwing, insert a new run row with `status: 'queued'` for the requested job, and return it in the response like any other created run. No worker is forked yet.

## 3. Promote the next queued run when the customer's active run reaches `waiting` or is manually `stopped`

Wherever a run's status is updated to `waiting` (the legacy `runFillLoop` finishing with no leftover fields, and the Workday monitor/controller reaching a reviewable state) **or** the admin manually stops a run, add one check afterward: **is there a `queued` run for this same customer?** If yes, take the oldest one (lowest `id`) and launch it now:

- If the active run reached `waiting`: reuse that customer's **existing** `batch_session` (the browser is already open, sitting on the job that's now `waiting` for review) — open a **new tab** in it (the same `tab-new` mechanism already used for the shared-session, multiple-customers-one-window case, just applied within one customer's own dedicated session over time instead of across customers). Navigate that new tab to the queued job's URL and begin the normal fill flow for it (`opening` → `filling` → …), updating that run's row as it progresses. The job that is `waiting` keeps its own tab open and untouched, exactly as it is today — promoting the next job never closes or disturbs a tab that's ready for review.
- If the active run was manually `stopped`: the admin has explicitly abandoned that job, so the customer is free — start the queued job fresh, in a new browser window (same as any other first job for that customer), not reusing the stopped run's (now closed) session.
- The promoted row's `status` must move off `'queued'` in the **same** update that sets its `batch_session`, not a later one — otherwise it briefly matches both the queued list and the active list at once (it appeared in both Dashboard cards for a moment during testing until this was fixed).

If the active run instead reaches `error`, `needs_input`, or `needs_signup`, **do not** promote the next queued run — that customer's queue stays blocked until the admin resolves or manually stops the blocking run (per the review decision: nothing is silently skipped).

## 4. Require a dedicated Chrome profile to be pickable

`jobPickService.js`'s eligibility computation (job-specific answers + resume today) gains one more condition: `person.chrome_profile === 'Customer automation'`. A customer missing it shows **Complete profile** in the Profile column exactly as any other missing requirement does today, linking to that customer's Chrome setup section.

## 5. Dashboard: add a Queued section, auto-add tabs for new customers

- Each customer tab shows three lists: **Queued**, **Currently applying**, **Previously applied**. `GET /api/apply-runs/dashboard` groups by status: `queued` → Queued, anything else except `stopped` → Currently applying, `stopped` → Previously applied (unchanged from today).
- A Queued row shows the job title/company and when it was queued. It gets a **Remove from queue** action (deletes the row; does nothing to any running browser since none exists yet for a queued row).
- If a customer gets their very first run (queued or active) while the Dashboard is already open, add their tab automatically on the next poll instead of requiring the admin to use **+**.

## 6. Check and stop

1. Walk [validation.md](validation.md) as a non-coder would.
2. Confirm starting a second job for a customer who's already applying no longer errors — it appears under **Queued** on their Dashboard tab instead.
3. Confirm that job starts automatically, in a new tab of the same customer's browser window, the moment their first job reaches "Ready for review" — with no admin action required.
4. Confirm a job that errors or needs input does **not** release the next queued job; the admin has to stop or resolve it first. Confirm manually stopping the blocking job **does** release it — the queued job starts fresh in a new window.
5. Confirm a customer without a dedicated Chrome profile still cannot be checked on Pick customers.
6. Confirm two different customers, both started, still get two fully independent windows running at the same time — no cap, no queueing between different people.
7. Stop. Do not add a cross-customer cap, do not touch the Workday flow's own 2-worker setting, do not change Submit behavior.
