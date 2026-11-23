# Plan — Company apply, job links (Phase 1, first spec)

This folder is **Subphase 1 only**: the admin pastes a job link, we store it, we show it again later, and they select **this job**. The catalog is the shared posting later features consume. It does not own Chrome, eligibility, Fill with AI, Optimize resume, or Submit.

This slice is **built**. Keep it working. Do not reshape it to make Pick customers or Fill with AI easier. Do not put field questions, picks, or answers on the catalog table.

The whole Company apply UI is for an **ESL, non-coder admin** who applies **for customers** (never for themselves) and handles a **large number of applications each day**. Plain words. Obvious buttons. Compact lists. Search. Counts. No ids, no logs, no manuals.

Later work is tagged `<placeholder>` below. Do not implement those tags in this spec.

Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md), [specs/roadmap.md](../roadmap.md). React + Node + SQLite. No Redis. No LangGraph. Do not edit the frozen explore/replay spec. Do not auto-Submit.

Independence: job-link catalog only. Consume nothing from Profiles except that customers exist. Do not change Profiles or Dice. Pick customers and AI fill **consume** the selected URL from this screen. If another feature must change this catalog, **stop**, tell the human, and update this folder’s `plan.md` / `requirements.md` / `validation.md` first.

Keep `/legacy/companies` and `/legacy/flow`. You may read them for insight. Do not put those layouts on the new screen.

## UI for customers, ESL, high volume

Every screen in this feature (this spec and later placeholders) follows the same rules:

1. Copy talks about **customers** and **this job**, not threads, payloads, or catalogs.
2. Short sentences. Everyday labels: Job link, Save job, Saved jobs, This job is ready, Pick customers. Never `job_url`, `profile_id`, or `HITL`.
3. High volume: many jobs per day, many customers later. High-level list first (search, compact rows, count). One selected job is enough. Do not stack full forms.
4. Newest saved jobs at the top. Search by company or words in the link.
5. One place, one job. This screen saves and picks a posting. Customer checkboxes, Chrome, Fill with AI, and Submit stay off this list.
6. Errors in ordinary English: “Paste a job link to save it.” “That job is already saved.” “Pick a job first.”

## 1. Open Company apply as a real screen

`/companies` is the Company apply home (nav after Profiles). Not a Phase 0 placeholder. Not a run screen.

1. Title: Company apply. Short line: “Save a job link for your customers. You will pick people later.”
2. Badge: **Ready**. Not `subphase_1`.
3. No **Start company apply** that opens Chrome. No Now line. No logs.
4. Home card for Company apply says **Open**.
5. Selecting a saved job does not open Chrome, does not fill, and does not start apply.

## 2. Store job links in SQLite (reusable catalog)

The link is **not** owned by one customer. Maya and Omar can both use it later without a second paste. That is how a busy day reuses the same posting.

1. Catalog table (`job_links`, not `jobs.profile_email`). Unique job URL. Optional title and company if we have them; URL is enough to save.
2. Admin-only write. Non-admin cannot add to the catalog.
3. Duplicate paste of the same URL does not create a second row. Show the existing one: “That job is already saved.”
4. List endpoint returns saved links newest first (url, title/company if any, saved date).
5. Do not write `jobs` / `company_jobs` per customer yet. That is a later placeholder when apply starts.
6. Do not store this posting’s field questions, eligibility, or picks on this table. Those live in [2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/plan.md), keyed by the same URL. Do not store Fill with AI answers here; answers live on the customer. Do not store job descriptions, ATS scores, or Desktop resume paths here; those live in [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/plan.md).

## 3. Paste, save, list, pick

Beginner UI. Built for a long list of jobs in one day.

1. Field: **Job link**. Button: **Save job**.
2. Empty or not-a-URL → “Paste a job link to save it.”
3. After save, the link appears in **Saved jobs** with a count (`12 jobs`). Show company or title if we have it; otherwise the link. Never an id.
4. Search box on the list (company or link). Compact rows. Scroll; do not paginate with jargon.
5. Leave the page and come back: list loads from the database.
6. Admin selects one saved job (highlight / radio). Helper: “This job is ready.” Selecting does not start apply and does not open Chrome.
7. No customer checkboxes on this screen. No Fill with AI. No missing-question list.

## 4. Handoff — Pick customers (built, not this folder)

**Pick customers** on the selected job is owned by [2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/plan.md). Keep the control on this list so the admin can leave the catalog and pick people.

This folder does **not** own:

- Opening Chrome to read this posting’s questions
- Eligibility, **Complete profile**, or the customer checkbox list
- **Fill with AI** / **Save** on the This job card ([2026-10-26-ai-fill-job-answers](../2026-10-26-ai-fill-job-answers/plan.md))
- **ATS score**, **Optimize resume**, JD storage, Desktop files ([2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/plan.md))
- Start apply, Submit, or a tab per customer

What this catalog **must keep providing**:

1. A reusable job URL that is not tied to one customer.
2. The selected posting (URL + label) for `/companies/customers?url=`.
3. No Chrome and no apply start when the admin only selects a row here.

If Pick customers, Fill with AI, or Optimize resume needs extra columns on `job_links`, stop. That is their table, not this one.

**Today’s jobs** (date, time, customer, job title, link) is an iterate of this home screen, owned by optimize-resume. Keep it a compact list. It does not start apply.

## 5. Check and stop

1. Walk [validation.md](validation.md) as a non-coder would.
2. Confirm no headed Chrome, no fill, no Submit, no Dice from **this** screen. Pick customers may open Chrome on the **next** screen; that is the other spec.
3. Confirm the list stays readable with many saved jobs (search + compact rows + count).
4. Confirm the same saved job can be reused for another customer without a second paste.
5. Stop. Do not implement anything inside `<placeholder>` tags below.

## 5b. Next — Optimize resume using AI

Owned by [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/plan.md). Do not build it in this folder. Do not put JD or resume paths on `job_links`. That spec may add **Today’s jobs** on this home screen.

<placeholder id="subphase-3-independent-tabs">

## 6. Next — One independent tab per customer

**Not this spec.** Own folder later. Do not build.

Each pair (this job + one eligible, checked customer) opens its own headed tab. Parallel runs do not share answers or Chrome. Dashboard shows one simple row per customer (name, this job, what is happening now). Closing one tab does not stop the others. **Start apply** on Pick customers stays off until that folder.

</placeholder>

<placeholder id="subphase-4-human-review">

## 7. Next — Review, then Submit

**Not this spec.** Own folder later. Do not build.

Prefill ~95% from that customer (Apply Passport, resume, saved answers, including Fill with AI values already on the customer). Leftover fields stay on the page. Dashboard says **Review, then Submit**. The admin clicks Submit on the company site. The product never auto-Submits. Reviewing Maya does not submit Omar.

</placeholder>

<placeholder id="subphase-5-close-and-record">

## 8. Next — Close and record for the day

**Not this spec.** Own folder later. Do not build.

When that customer’s application is done, mark this **customer + job** for **today** (applied / skipped / error). Close only that tab. The saved job stays in the list for the next customer. The day’s list stays compact so a busy day is still readable.

</placeholder>
