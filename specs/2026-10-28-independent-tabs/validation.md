# Validation — Independent tabs (Phase 1, fifth spec)

Merge when an admin with no coding background can do this in the dashboard, with no terminal.

## Checklist

1. Log in as admin. Company apply → saved job → Pick customers. Check two eligible customers. **Start apply** becomes enabled showing **"Start apply for 2 customers"**. An unchecked row does not count. Checking an ineligible row is impossible (no checkbox). Checking zero eligible rows leaves Start apply disabled with helper "Check at least one eligible customer to start."
2. Click **Start apply**. The page navigates to Company apply home. Under **Today's runs**: two rows appear — one per customer — both showing "Opening Chrome for {name}…" or "Filling {name}'s form…". Count says "2 runs today."
3. Two separate headed Chrome tabs open. Tab A is filling Customer A's form; Tab B is filling Customer B's form. The forms are on the same job URL but each has that customer's own name, email, phone, and answers. Customer A's name does not appear on Customer B's tab and vice versa.
4. After fill finishes, each row changes to **"Ready — {name}. Open to review."** with an **Open** button. Clicking **Open** brings that tab to the front (does not open a new tab, does not navigate the dashboard).
5. Click **Stop** (×) on one run. That tab closes (or is left open but marked stopped). The other tab continues filling or stays ready. The stopped row shows "Stopped." with no spinner.
6. Click **Try again** on a failed or stopped run. A new row appears for that customer and a new tab opens. The original row stays in history. Retrying does not re-open tabs for customers whose runs are still active.
7. Manually close one headed Chrome tab (click the browser X). On the next status poll (≤ 5 s), that run's row updates to **Done** or **Error** — it does not stay stuck on "Filling" forever.
8. No form is auto-submitted. After fill, each tab is still open on the company form, not on a confirmation page. The admin clicks Submit themselves.
9. Start apply for the same customer + job a second time: a new row appears in Today's runs; existing rows stay in history. No duplicate rows are created for a single click.
10. Start apply is not visible on the **Saved jobs** list — only on Pick customers after Chrome has read this job.
11. Company apply home **Today's runs** defaults to today. Selecting yesterday shows older rows (if any). Rows from other jobs also appear in the home-page list (not filtered to one job URL). A job title and customer name appear on every row — no run IDs.
12. No Dice, no LinkedIn, no Handshake are triggered by Start apply.

## Automated

Existing job-link, pick-customers, fill, and optimize tests stay green. New tests:

- `insertRun` creates a row with `status = 'opening'` and a unique `session_id`
- `updateRun` sets status and updates `updated_at`
- `listRuns` returns rows for that job URL on today, newest first
- `listRuns` with a date string returns only rows with `started_at` matching that date
- `launchRun` with a mock `openPage` and `replayBoundForm` transitions status: opening → filling → waiting
- `launchRun` when `replayBoundForm` throws: status becomes `error`, `error` field is set, no unhandled rejection
- Two concurrent `launchRun` calls use different session IDs — no shared state
- `POST /api/apply-runs/start` with an ineligible customer email → 400
- `POST /api/apply-runs/start` with an unknown job URL → 400
- `POST /api/apply-runs/stop/:id` on a running run → status becomes `stopped`
- `POST /api/apply-runs/retry/:id` on an `error` run → new run row inserted, old row unchanged
- Pick customers: `pickedCount > 0` → Start apply button is enabled in the rendered component
- Pick customers: `pickedCount === 0` → Start apply button is disabled

## Not done if

- Start apply stays disabled on Pick customers even when eligible customers are checked
- Clicking Start apply opens all tabs sequentially (blocking) instead of in parallel
- Two customers' tabs share a fill session — Customer A's answers appear on Customer B's form
- A tab is auto-submitted — any tab lands on a confirmation page without the admin clicking Submit
- Stopping one run closes or interrupts another run's tab
- A manually closed tab leaves its run row stuck in "Opening" or "Filling" forever (no timeout / graceful detection)
- Today's runs section is missing from Company apply home
- Run rows show internal IDs, CDP URLs, or session strings instead of customer name + job title
- Start apply appears on the Saved jobs list (it must only be on Pick customers)
- Retrying a failed run overwrites the error row instead of adding a new row
- Eligible customers lose their check state after Start apply navigates away (picks must be persistent in SQLite, not only React state)
- This slice ships leftover-field review, applied/skipped flags, or Dice
