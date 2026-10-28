# Requirements — Independent tabs (Phase 1, fifth spec)

## Context

Roadmap Phase 1, subphase 5. Pick customers, Fill with AI, and Optimize resume are already in. The admin has checked one or more eligible customers for a saved job. Now **Start apply** should work: one headed Chrome tab opens per checked customer, each fills the job form from that customer's profile in parallel, and the admin can see what is happening across all of them. The admin still clicks Submit on each form — the product never auto-submits.

## In scope

- **Start apply** on Pick customers becomes enabled when at least one eligible customer is checked. Clicking it launches one headed tab per (job URL, checked customer) pair. Tabs run in parallel without sharing fill state or browser session.
- **Apply runs** section on Company apply home shows every in-progress run: customer name, job title, status, and a button to bring that tab to focus. Compact rows. Count. Today's default; the admin can pick another date.
- Each run goes through these states: **Opening** (Chrome starting) → **Filling** (auto-fill in progress) → **Ready to review** (fill done, form still open, waiting for human Submit) → **Done** (tab was closed by admin after Submit) → **Error** (fill failed). The admin can also **Stop** an individual run at any stage.
- Auto-fill uses the same machinery as Fill with AI / Save: existing passport, resume, saved answers, and application answers for this customer. No new fill logic. Answers that are missing or human-only are left blank on the form for the admin.
- Each run is stored in a new SQLite table (`apply_runs`) keyed by (job URL, customer email, started timestamp). A second "Start apply" for the same customer + job adds a new row (history kept). It does not overwrite the picks or mark the job as submitted.
- Stopping one run never stops another run's tab or fill.
- Closing the headed tab for a run manually (browser X button) does not crash the backend — the run moves to **Done** or **Error** on the next status poll.
- No auto-Submit on the company form. No Dice. Start apply does not appear on the Saved jobs list — only on Pick customers.
- This slice does **not** implement: leftover-field review UI (Phase 1.6), marking applied / skipped (Phase 1.7), or close-and-record.
