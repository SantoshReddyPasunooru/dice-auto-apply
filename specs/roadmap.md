# Roadmap

Each phase is one mergeable slice **and one feature**. Keep the UI simple enough for an admin with no coding background. Company ATS forms still never auto-Submit.

The admin is the operator. Customers hired the admin. Apply always runs for a **customer**, never for the admin.

## How we implement (independence)

Build one feature at a time. Do not fold another feature’s work into this slice.

- Each feature has its own folder under `specs/` with `plan.md`, `requirements.md`, and `validation.md`.
- Implement only that feature’s screens, routes, and workers. Consume shared contracts (selected customer, Apply Passport, human owns Submit). Do not reshape another feature to make this one easier.
- If this feature **must** change another feature: **stop**. Tell the human which other feature, which files, and why. Then update **that** feature’s `plan.md`, `requirements.md`, and `validation.md` (and this roadmap if order or done-when changed) **before** editing that feature’s code.
- Do not silently edit a sibling spec “while we are here.”

## Phase 0 — Customer profiles with 95% prefill

High-level customer list (search, compact rows, scales toward 100). Low-level one-customer screen (Apply Passport, resume, extra documents, optional EEO, details). Admin is hidden from the list. Incomplete passport blocks auto-fill and says **finish Profile** in plain words.

Done when an admin can add, edit, and delete customers in the UI, change email, attach extra documents, open one without mixing another’s answers, and a company apply can use that customer’s passport without the terminal.

## Phase 1 — Automated mass apply for company jobs

Implement **one subphase at a time**. Each subphase keeps its own spec folder. Subphases **1–3 are in**. **Next** is optimize resume.

1. **Job link** ([2026-10-26-company-apply](2026-10-26-company-apply/plan.md)) — **in.** Admin pastes a job URL; reusable SQLite catalog (not owned by one customer); select this job; **Pick customers** handoff on that row. Catalog does not store questions, picks, answers, JD, or resume files. Later customers reuse the same link with no re-paste. **Today’s jobs** is an iterate when optimize-resume ships.
2. **Pick customers** ([2026-10-26-company-apply-pick-customers](2026-10-26-company-apply-pick-customers/plan.md)) — **in.** Admin selects which customers to apply as for that job (never the admin). Chrome opens **once** to read this posting’s field questions (`submit: false`), then eligibility is compared to each saved profile. **Complete profile** opens the customer screen with **this job’s missing questions** so those values can be saved and reused. No fill on the company site. No Submit. No tab per customer. Profiles iterate: [2026-10-26-profiles-onboarding](2026-10-26-profiles-onboarding/plan.md) section 6. Optimize-resume iterates this read so the same Chrome also stores the **job description**.
3. **AI fill this job’s answers** ([2026-10-26-ai-fill-job-answers](2026-10-26-ai-fill-job-answers/plan.md)) — **in.** **Fill with AI** writes every missing fillable answer from that customer’s resume and saved details (including experience questions). Admin reviews. **Save** sits next to Fill with AI. Answers reuse on later jobs when the question is similar. Profiles iterate: section 6 item 9. No ATS fill. No Submit.
4. **Optimize resume using AI** ([2026-10-27-optimize-resume-ai](2026-10-27-optimize-resume-ai/plan.md)) — **next.** Grab JD into the This job box; **ATS score** is technical-keyword overlap only (aim 90–95%); compact card; **Optimize resume** weaves missing tech keywords into at most 25% of bullets; **Open new resume** opens the Desktop file; **Today’s jobs** report. Profiles / Fill with AI card / Pick customers Chrome / Company apply home iterate. No ATS fill. No Submit.
5. **Independent tabs** ([2026-10-28-independent-tabs](2026-10-28-independent-tabs/plan.md)) — **next.** One headed tab per (job link, customer) in parallel; runs do not share fill state. **Start apply** on Pick customers becomes enabled. Apply runs section on Company apply home shows live status. No auto-Submit. No leftover-field review (Phase 1.6). No close-and-record (Phase 1.7).
6. **Human in the loop** — later spec — review leftover fields; human clicks Submit on the company form; no ATS auto-Submit.
7. **Close and record** — later spec — close that run only; mark that customer + job for that day as applied / skipped / error. Can use the optimize-resume history table as the day’s job list.

Done when all seven subphases are merged: reuse a saved job link, fill this job’s missing answers with AI, optimize a resume for this posting, run several customers in parallel, review each form, Submit by hand, and see that day’s results without killing sibling runs.

Dice stays a placeholder. Do not connect Dice or run Easy Apply in this phase.

## Phase 2 — Automated Dice apply, connected

Dice Easy Apply runs from the dashboard for **selected customers**. Connection is that customer’s Dice login/session (connected / not connected). Admin never runs Dice as themselves.

Done when several customers can run Dice apply from the UI with a working connection, without `python -m automation.dice.main`.

Company apply must already be its own screen. Do not mix Dice connection into Profiles or Company apply. If Dice needs a Profiles or Company-apply change, follow **How we implement** above.

## Phase 3 — Busy-list extras (optional)

Only if ~100 customers still feels heavy: filter Ready vs Finish Profile, pin active customers. Not before Phase 0’s two-level list is in daily use.

## Later phases (to plan)

Not scheduled yet. Candidates, not commitments:

- LinkedIn outreach and Handshake as their own screens (same beginner-friendly rules, customer-scoped)
- Greenhouse families / replay for a second customer (Python worker; see the frozen explore/replay spec)
- Workday / Lever / Ashby on the same heartbeat
- Collapse remaining Node fill into the Python worker

Write a short spec (`plan.md`, `requirements.md`, `validation.md`) before starting any of these.
