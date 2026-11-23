# Validation — Parallel apply with per-customer queue and Dashboard status

Merge when an admin with no coding background can do this, with no terminal.

## Checklist

1. On Pick customers, a customer whose Chrome profile is not yet set up cannot be checked — the row shows **Complete profile**, same as any other missing requirement today.
2. Check two different customers who both have a dedicated Chrome profile. Click **Start application for 2 customers**. Two separate Chrome windows open and both begin filling at roughly the same time — this already works today and must keep working.
3. Start a job for a customer who already has one running (any status that isn't "waiting for review" or "stopped"). Instead of an error message, the new job appears on that customer's Dashboard tab under **Queued**.
4. Let the customer's first job finish filling and reach **Ready for review**. Within a few seconds, the queued job automatically starts: a **new tab** opens in the *same* browser window (not a second window), and it begins filling. The first tab stays open, unchanged, still ready for review.
5. Make a job error out or pause needing input instead of reaching "waiting." Confirm the next queued job for that customer does **not** start — it stays in Queued until the admin stops or resolves the blocking job. Then click **Stop this task** on the blocking job and confirm the queued job promotes immediately, in a fresh window.
6. Use **Remove from queue** on a queued job before it starts. It disappears from Queued and never opens a tab.
7. Open the Dashboard for a customer who has never had a run before, start a job for them, and confirm their tab appears automatically without a page reload.
8. No window is ever auto-submitted. Each stays open on the company form for the admin to review and submit by hand.
9. Two different customers' queues never interact — queuing is per customer, not shared or ordered across people.

## Automated

- `jobPickService` eligibility: a customer with job answers and resume complete but no dedicated Chrome profile is not eligible.
- `jobPickService` eligibility: the same customer becomes eligible once `chrome_profile` is set, with nothing else changed.
- Starting a job for a customer with no unclosed run: launches immediately (status `opening`), same as today.
- Starting a job for a customer with an unclosed run: creates a `queued` row instead of throwing; no worker is forked.
- A run reaching `waiting` with a `queued` row for the same customer: the oldest queued row is promoted to `opening` in a new tab of the existing session; the `waiting` run's own row and tab are untouched.
- A run manually set to `stopped` with a `queued` row for the same customer: the oldest queued row is promoted to `opening` in a brand-new session (fresh window), not reusing the stopped run's (closed) session.
- A run reaching `error`, `needs_input`, or `needs_signup`: no queued row for that customer is promoted.
- Multiple queued rows for one customer promote in the order they were created (oldest first).
- Promoting a queued row sets `status` and `batch_session` in the same update, so the row is never simultaneously `queued` and present in `listUnclosedRuns()`.
- `GET /api/apply-runs/dashboard` groups `queued` runs separately from unclosed/active runs.
- Removing a queued run deletes its row and never triggers a worker.
- Existing independent-tabs tests (two concurrent different-customer runs use different sessions, stopping one does not affect the other, no auto-submit) stay green.

## Not done if

- A customer without a dedicated Chrome profile can still be checked and started on Pick customers.
- Starting a second job for a customer who's already applying still produces an error instead of queuing it.
- A queued job is promoted while the job ahead of it is still actively filling, or while it's in `error`/`needs_input`/`needs_signup`.
- Promoting a queued job after the prior job reached `waiting` opens a second browser window for that customer instead of a new tab in the existing one.
- Promoting a queued job after the prior job was manually stopped does **not** start a fresh window (it fails to do anything, or crashes trying to reuse the closed session).
- Promoting a queued job closes, reloads, or disturbs a tab that is waiting for review.
- A cap on how many different customers can run at once is introduced anywhere.
- The Workday flow's existing internal 2-worker setting is changed.
- A new customer's first run does not appear on the Dashboard without a manual page reload.
- Any window is auto-submitted.
- Two customers' queues affect each other.
