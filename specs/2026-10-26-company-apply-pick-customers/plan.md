# Plan — Company apply, pick customers (Phase 1, second spec)

This folder is **Subphase 2 only**: after a saved job is selected, the admin picks which **customers** to apply as. Eligibility for this job comes from **this posting’s field questions**, read once in Chrome, then compared to each saved profile **and** saved answers. No fill on the company site. No Submit. No tab per customer.

The whole Company apply UI is for an **ESL, non-coder admin** who applies **for customers** (never for themselves) and handles a **large number of applications each day**. Plain words. Obvious buttons. Compact lists. Search. Counts. No ids, no logs, no manuals.

Later work is tagged `<placeholder>` below. Do not implement those tags in this spec.

Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md), [specs/roadmap.md](../roadmap.md). React + Node + SQLite. Headed Playwright to **read** the form (`submit: false`). No Redis. No LangGraph. Do not edit the frozen explore/replay spec. Do not auto-Submit.

Independence: pick-customers owns the job-question read, eligibility, and picks. It **must** change Profiles so **Complete profile** can show **this job’s missing questions** and save those values on the customer. Update [2026-10-26-profiles-onboarding](../2026-10-26-profiles-onboarding/plan.md) first, then Profiles code. Consume the selected job from [2026-10-26-company-apply](../2026-10-26-company-apply/plan.md). Do not reshape Dice. Do not put questions onto the job-link catalog table; store them in this feature’s own table keyed by job URL. Do not duplicate the full one-customer editor on Company apply. The same Chrome read also captures job description for [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/plan.md); that feature stores the JD.

Keep `/legacy/companies` and `/legacy/flow`. You may read them for insight. Do not put those layouts on the new screen.

## UI for customers, ESL, high volume

Every screen in this feature follows the same rules:

1. Copy talks about **customers** and **this job**, not threads, payloads, or catalogs.
2. Short sentences. Everyday labels: This job, Pick customers, Complete profile, Checking this job, Start apply, Back to saved jobs, Back to this job. Never `profile_id`, `HITL`, or `job_url`.
3. High volume: **one Chrome open per job**, not per customer. Then a compact customer list (search, rows, count). Do not stack full profile forms on the picker.
4. Admin is never in the list. Only **eligible** customers get a checkbox. Ineligible rows say **Complete profile** and cannot be checked.
5. One place, one job on the picker. Missing answers are filled on the existing customer screen, with a **This job** card for this posting only.
6. Errors in ordinary English: “Pick a job first.” “Could not read this job. Try again.” “This person is not ready. Complete profile first.”

## 1. Second Company apply screen

The job list stays on `/companies`. Picking people is the next step, not a second feature mixed into the Profiles list.

1. After a saved job is selected, **Pick customers** opens `/companies/customers`. The selected job stays visible at the top (company or title, and the link). Never an id.
2. An obvious **Back to saved jobs** button at the top returns to the Saved jobs list. Large enough to find without hunting. It does not start apply. It does not leave Chrome piled up.
3. No job selected → do not show an empty customer picker. Send the admin back with “Pick a job first” and the same **Back to saved jobs** control.
4. Title still **Company apply**. Short line: “Pick customers for this job. You will start apply later.”
5. Badge stays **Ready**. No Now line. No logs.
6. No customer checkboxes on the Saved jobs list. That list only selects the posting. Selecting a job on that list still does not open Chrome.

## 2. Read this job’s field questions in Chrome (once)

Eligibility is about **this posting**, not a generic 20/20 stamp by itself.

1. When the admin opens Pick customers for a job that has no stored questions yet, open **this job link** in headed Chrome. One window. `submit: false`. Do not fill any field. Do not click Submit.
2. Read the form’s field questions (required labels, resume/CV, dropdowns, options). Use the existing question helpers (`extractQuestions` / `answerFor`). Also read the **job title** and **job description** on that page so Optimize resume can score ATS without a second Chrome (stored by [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/plan.md), not on `job_links` and not in this feature’s questions table). Then **close** that Chrome window so tabs do not pile up.
3. Store the question list with **this job URL** in SQLite (this feature’s table, not `job_links` columns). Coming back reuses the stored questions so the customer list stays usable. Chrome still tries to grab the JD (Greenhouse `job_app` also opens the `/jobs/{token}` listing). [optimize-resume](../2026-10-27-optimize-resume-ai/plan.md) puts that JD in the Job description box on This job (admin can add sentences). If it is still missing, they paste there — do not block Pick customers on a missing JD. **Check this job again** re-reads questions and JD.
4. While Chrome is open, the screen says **Checking this job** in plain words. The customer list waits until questions are saved.
5. If the page cannot be read: “Could not read this job. Try again.” No customer checkboxes. No apply start.
6. Do not open one Chrome per customer. Do not start fill. Do not run Dice.

## 3. Compare each profile to this job’s questions

Same shape as Profiles so ~100 people stay usable: search, compact rows, count. Do not open the one-customer editor on this screen.

1. Load customers from `listCustomers`. The admin account never appears.
2. For each customer, compare **this job’s stored questions** to that customer’s saved profile (Apply Passport, resume, extra details) **and** saved application answers. Use the same matching as fill (`answerFor` / bind questions / answer keys).
3. **Eligible** = every required question on this job already has a saved value we can reuse, except leftover human-only essays and optional EEO. Required fillable includes passport fields this form asks, resume/CV, extra details (GitHub and the rest), **and** unmatched required questions the admin can type once (hybrid yes/no, consent, and similar). Those unmatched answers save on the customer and reuse on later jobs.
4. **Ineligible** = at least one required fillable question has no saved value. Checkbox off. Show **Complete profile**. Helper: “This person is not ready. Complete profile first.”
5. Compact row: name, Eligible or Complete profile, checkbox only if eligible. Email muted. Never an id. Never dump the raw question list on the row. Eligible rows still have an **Optimize resume** button (same customer screen, this job in the link) so a complete profile can still open ATS / Optimize. Ineligible rows keep **Complete profile**.
6. **Complete profile** (and **Optimize resume** on an eligible row) opens the existing customer screen at `/profiles/:email` with **this job** in the link (`?job=`). Profiles shows a **This job** card with **only the missing questions for this posting** (ATS labels, dropdowns when we stored options). Mapped questions write the usual passport / details / resume fields. Unmatched questions write saved answers on that customer. **Save** persists. **Back to this job** returns to Pick customers. Re-compare uses stored questions (no second Chrome). If the values are there, they are eligible. Later jobs reuse the same saved answers — do not make the admin type them again.
7. Eligible customers can be checked. Checking does not open Chrome and does not start fill. Checking also does not hide **Optimize resume**.
8. Remember who was picked **for this job** in SQLite so Complete profile does not clear the boxes. A different saved job has different questions and different picks.
9. Saving a pick does not write `jobs` / `company_jobs` as an application. That is a later placeholder when apply starts.
10. Admin-only write. Non-admin cannot pick customers, read a job, or load this job’s missing questions.

## 4. Start apply

1. **Start apply** is enabled when at least one eligible customer is checked. Label: `Start apply for N customer(s)`.
2. When nothing is picked, the button is disabled. Helper: “Check at least one eligible customer to start.”
3. When ≥ 1 eligible customer is picked, helper: “This job is ready. Click Start apply to open Chrome for each customer.”
4. On click: `POST /api/apply-runs/start` with `{ url, emails: pickedEmails }`. On success, navigate to `/companies` (Company apply home) where Today’s runs shows the live status.
5. Do not auto-Submit. The admin clicks Submit on each form.

## 5. Check and stop

1. Walk [validation.md](validation.md) as a non-coder would.
2. Confirm Chrome opened once to read this job, then closed. Confirm no fill, no Submit, no Dice, no tab per customer.
3. Confirm Complete profile shows **this job’s missing questions**, Save stores them on the customer, and coming back can make them eligible without a second Chrome.
4. Confirm the list stays readable with many customers (search + compact rows + count).
5. Stop. Do not implement anything inside `<placeholder>` tags below.

## 6. Start apply — independent tabs (done in [2026-10-28-independent-tabs](../2026-10-28-independent-tabs/plan.md))

Start apply is live. Each checked eligible customer opens its own headed Chrome tab. Parallel runs do not share answers or Chrome. Today's runs on Company apply home shows one row per customer (name, this job, status). Closing one tab does not stop the others.

<placeholder id="subphase-4-human-review">

## 7. Next — Review, then Submit

**Not this spec.** Own folder later. Do not build.

Prefill ~95% from that customer. Leftover fields stay on the page. Dashboard says **Review, then Submit**. The admin clicks Submit on the company site. The product never auto-Submits. Reviewing Maya does not submit Omar.

</placeholder>

<placeholder id="subphase-5-close-and-record">

## 8. Next — Close and record for the day

**Not this spec.** Own folder later. Do not build.

When that customer’s application is done, mark this **customer + job** for **today** (applied / skipped / error). Close only that tab. The saved job stays in the list for the next customer. The day’s list stays compact so a busy day is still readable.

</placeholder>
