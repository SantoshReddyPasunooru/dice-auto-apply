# Requirements — Parallel apply with per-customer queue and Dashboard status

## Context

This builds on [2026-10-28-independent-tabs](../2026-10-28-independent-tabs/plan.md), which already shipped **Start apply** and the `apply_runs` table. Checked facts about what exists today (confirmed by reading the actual code, not assumed):

- When the admin checks several **different customers** for one job and clicks **Start application for N customers**, every customer's run already launches without waiting for the others. A customer with a dedicated Chrome profile already gets their own separate Chrome browser window, isolated from every other customer's window. This is already true parallel automation across customers.
- A customer **without** a dedicated Chrome profile does not get their own window — they share one browser window with other such customers (tabs, filled one at a time). This is the one real gap in the across-customers case.
- Today, if the admin tries to start a **second job for a customer who already has one running**, the request is flatly **rejected** ("This customer already has a task. Open or stop that task before starting another.") — there is no queue.
- Each customer has exactly **one** dedicated Chrome profile (one browser user-data directory). Two Chrome processes cannot run against the same profile at the same time — this is a hard technical limit, not a policy choice. So a customer can only ever have one job *actively* driving their browser at once, regardless of any other setting.
- The Dashboard page (shipped this session, no formal spec yet — written here retroactively) already shows every run grouped into a tab per customer, split into **Currently applying** and **Previously applied**.

## Decisions made in review

- **No global cap on how many different customers can be applying at once.** Each customer already gets their own isolated Chrome window; there is no system-wide limit on how many customers run in parallel. (This also means the earlier idea of giving the non-Workday flow a Workday-style "max 2 at once" limit is dropped — it's superseded by the per-customer queue below, which is what actually keeps one customer's resource use bounded.)
- **A queued job only promotes to "currently applying" when the job ahead of it reaches "waiting for review" or is manually stopped by the admin.** If a job errors out or pauses needing input instead, the queue for that customer stays blocked — nothing is silently skipped. The admin must stop or resolve that job before the next queued one starts; stopping it counts as resolving it, and releases the queue immediately. This trades "the queue could get stuck behind one bad job" for "nothing ever gets buried or skipped without the admin seeing it."

## What the admin actually asked for

1. Picking several **different customers** for one job: already works today for customers with a dedicated Chrome profile (see gap below).
2. Picking (or having already picked) **multiple jobs for the same customer**: instead of rejecting the second one, queue it. Only one job per customer is ever actively being filled. The rest of that customer's jobs wait in a **Queued** list and start automatically, one at a time, as the customer's current job reaches "waiting for review."
3. The Dashboard shows, per customer tab, three lists: **Queued**, **Currently applying**, **Previously applied**.

## In scope

- **Per-customer job queue.** Starting a job for a customer who already has an unclosed run (any status except `stopped`) no longer fails. It creates a new run in a `queued` state instead.
- **Automatic promotion.** When a customer's active run's status becomes `waiting` (ready for review), the oldest `queued` run for that same customer automatically starts: a new tab opens in that customer's *existing* dedicated Chrome window (the one still open from the job now waiting for review) and begins filling. If instead the admin manually **stops** the active run, the oldest `queued` run starts fresh in a brand-new window (the stopped run's window is gone). The customer never has two jobs being actively automated at once, and never needs a second Chrome window open for two jobs simultaneously.
- **A customer can only be checked (picked) for Start apply once their dedicated Chrome profile is set up** — same rule already used for the ✓ tick in the Profile column. This closes the across-customers gap identified above; every started run across every customer gets its own window.
- **Dashboard**: add a **Queued** section per customer tab, showing each queued job (title, company, when it was queued, its position) with a way to cancel it before it starts. "Currently applying" keeps showing the one active run (if any) with its live status, same as today. A brand-new customer's first run (queued or active) should appear as its own Dashboard tab without a manual reload.
- No change to how a form actually gets filled, how Submit works (still always the human), or the existing Workday flow's own internal behavior.

## Out of scope

- Any cap on how many different customers can run at once (explicitly rejected above).
- Changing the Workday flow's existing internal "max 2 Workday browser workers" setting — that is a separate, already-shipped tuning decision and is untouched here.
- Any change to resume optimization, AI fill, or job reading.
- Automatic Submit. Never.
- Making the across-customers shared-window fallback itself run in parallel — instead, picking is blocked until that customer has a dedicated profile, same as today's Profile-column rule.
- Automatically resolving an errored or stuck job to unblock its customer's queue. That is always a human action.

## Open question for review

**What happens to a queued job if the admin never comes back to review the job ahead of it?** Today's default (option 1 above) means that customer's queue can sit blocked indefinitely. Is that acceptable as the permanent behavior, or should there eventually be a reminder/notification when a customer has queued work stuck behind a long-unreviewed "waiting" job? (Not required for this slice — flagging so it's a conscious choice, not an oversight.)
