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

Implement **one subphase at a time**. Each subphase keeps its own spec folder. Subphases **1–5 are in**. **Next** is 5b max fill reiteration or 5c RAG profile retrieval.

1. **Job link** ([2026-10-26-company-apply](2026-10-26-company-apply/plan.md)) — **in.** Admin pastes a job URL; reusable SQLite catalog (not owned by one customer); select this job; **Pick customers** handoff on that row. Catalog does not store questions, picks, answers, JD, or resume files. Later customers reuse the same link with no re-paste. **Today’s jobs** is an iterate when optimize-resume ships.
2. **Pick customers** ([2026-10-26-company-apply-pick-customers](2026-10-26-company-apply-pick-customers/plan.md)) — **in.** Admin selects which customers to apply as for that job (never the admin). Chrome opens **once** to read this posting’s field questions (`submit: false`), then eligibility is compared to each saved profile. **Complete profile** opens the customer screen with **this job’s missing questions** so those values can be saved and reused. No fill on the company site. No Submit. No tab per customer. Profiles iterate: [2026-10-26-profiles-onboarding](2026-10-26-profiles-onboarding/plan.md) section 6. Optimize-resume iterates this read so the same Chrome also stores the **job description**.
3. **AI fill this job’s answers** ([2026-10-26-ai-fill-job-answers](2026-10-26-ai-fill-job-answers/plan.md)) — **in.** **Fill with AI** writes every missing fillable answer from that customer’s resume and saved details (including experience questions). Admin reviews. **Save** sits next to Fill with AI. Answers reuse on later jobs when the question is similar. Profiles iterate: section 6 item 9. No ATS fill. No Submit.
4. **Optimize resume using AI** ([2026-10-27-optimize-resume-ai](2026-10-27-optimize-resume-ai/plan.md)) — **in.** JD stored per job URL in `job_descriptions` table; **This job** card on the customer detail screen shows ATS score (technical keywords, alias expansion, tier weighting, depth multiplier), JD box, **Optimize resume** (up to 25% bullets, extend-or-swap, grouped before/after diff), **Open new resume** (Desktop `.docx`); role relevance **Fit N%** with auto-reject < 25% and **Undo**; hard eligibility gates (experience gap, country, background mismatch); **Today’s jobs** on Company apply home. No ATS fill. No Submit.
5. **Independent tabs** ([2026-10-28-independent-tabs](2026-10-28-independent-tabs/plan.md)) — **in.** One headed tab per (job link, customer) in parallel; runs do not share fill state. **Start apply** on Pick customers becomes enabled. Apply runs section on Company apply home shows live status. No auto-Submit. No leftover-field review (Phase 1.6). No close-and-record (Phase 1.7).
5b. **Max fill reiteration** ([2026-10-29-max-fill-reiteration](2026-10-29-max-fill-reiteration/plan.md)) — **spec written, not built.** Up to 4 fill passes per tab. Re-scan all visible fields after each pass. Classify each empty required field as a timing miss (retry same answer, longer wait) or an answer gap (LLM proposes from resume, saves on customer). After max passes, leftover required fields are stored on the run and shown in the dashboard as "N fields left" with plain labels. Tab stays open. No auto-Submit.
5c. **RAG profile retrieval for LLM gap fill** ([2026-10-29-rag-profile-retrieval](2026-10-29-rag-profile-retrieval/plan.md)) — **spec written, not built.** Before calling the LLM for a gap field, retrieve the top-5 most relevant chunks from the customer's indexed profile (resume sections, saved Q&A pairs, Apply Passport fields) using cosine similarity over Ollama `nomic-embed-text` embeddings cached in SQLite. LLM is instructed to answer only from retrieved context — no external knowledge. Silent fallback to full resume text if Ollama embedding is unavailable.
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

## Proposed — multi-page application workflows (review pending)

[Requirements](2026-11-09-multi-page-application-workflows/requirements.md), [staged plan](2026-11-09-multi-page-application-workflows/plan.md), and [acceptance checklist](2026-11-09-multi-page-application-workflows/validation.md). Workday first: each customer uses their own Chrome window, signs in when needed, completes and checks one page at a time, can continue after interruptions, and reviews the application before submitting it themselves. Draft only; implementation follows review, one stage at a time.

## Proposed — intelligent application agent (approval pending)

[Plain-language requirements](2026-11-13-intelligent-application-agent/requirements.md), [milestones](2026-11-13-intelligent-application-agent/plan.md), and [acceptance checks](2026-11-13-intelligent-application-agent/validation.md). Consolidate browser ownership, add contextual reasoning and visual recovery, independently verify field values, and prove repeatable CVS start-to-final-review preparation before broader rollout. No automatic submission. Draft only.

## Proposed — parallel apply with per-customer queue and Dashboard status (review pending)

[Requirements](2026-11-20-parallel-apply-dashboard-status/requirements.md), [plan](2026-11-20-parallel-apply-dashboard-status/plan.md), and [acceptance checklist](2026-11-20-parallel-apply-dashboard-status/validation.md). Iterates on Independent tabs (Phase 1, subphase 5): requires a dedicated Chrome profile before a customer can be picked for Start apply (closing the silent shared-window fallback); adds a per-customer job queue so a second job for a customer already applying waits its turn (as a new tab in their same browser) instead of being rejected, promoting only once the job ahead of it reaches "ready for review"; no cap on how many different customers run at once. Retroactively specs the Dashboard page (shipped this session), now with a Queued section per customer tab. Draft only; implementation follows review.
