# Requirements — Company apply, pick customers (Phase 1, second spec)

## Context

Roadmap Phase 1 continues here. The job-link catalog already exists. Admins are ESL and non-coders. They select one saved job, then check which **customers** to apply as (never themselves). Eligibility is **this job’s field questions**, read once in Chrome, compared to each saved profile and saved answers. Complete profile must show **this posting’s missing questions** on the existing customer screen. Fill, per-customer tabs, and Submit stay later specs.

## In scope

- Second Company apply screen after a saved job is selected
- **Pick customers** handoff on the job list (no checkboxes on that list; that list does not open Chrome)
- Selected job stays visible; obvious **Back to saved jobs** returns to the Saved jobs list
- One headed Chrome window to **read** this job’s field questions (`submit: false`). No fill. No Submit. Then close Chrome.
- Store those questions with this job URL (this feature’s table). Reuse questions on later visits even if the JD is still missing. Chrome still tries to grab the JD (Greenhouse listing page when the apply embed has none). [optimize-resume](../2026-10-27-optimize-resume-ai/requirements.md) shows that JD in the This job box (or the admin pastes if it is still empty). Do not block this picker.
- That same Chrome read also captures **job title + job description** for [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/requirements.md) (their table, not this questions table, not `job_links`)
- Customer list: search, compact rows, counts; admin hidden
- Checkbox only if **eligible for this job**: every required fillable question has a saved profile value or a saved application answer. Essays / leftover human-only questions do not block. Optional EEO does not block.
- Unmatched required questions (hybrid, consent, and similar) **do** block until the admin saves an answer on the customer
- Ineligible customers: no checkbox; **Complete profile** opens `/profiles/:email` with this job in the query so Profiles can show the missing questions
- Eligible customers: checkbox stays; **Optimize resume** opens the same `/profiles/:email` screen with this job in the query so ATS / Optimize are reachable when the profile is already complete
- A gaps API so Profiles can load **this job + this customer** missing questions without opening Chrome
- Profile completion (passport, resume, extra details, extra job answers) is saved on that customer and reused for later jobs; coming back re-compares without opening Chrome
- Remember picks per job in SQLite (draft, not applied)
- **Start apply** visible and off
- Admin-only write and Chrome read

## Out of scope

- One headed tab per customer, fill, heartbeat, Now line (next spec)
- Human Submit / HITL review
- Marking applied / skipped for the day
- Changing Profiles add/edit/delete, extra documents, or the 20 passport keys themselves
- Dice apply (Phase 2)
- Auto-Submit on any ATS
- Admin applying as themselves
- Opening Chrome once per customer
- Redis, LangGraph runtime, Playwright MCP
- Editing [docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md](../../docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md)

## Decisions

- **This folder = pick customers + one job-field read + eligibility gaps.** Job links stay in [2026-10-26-company-apply](../2026-10-26-company-apply/requirements.md). **Complete profile UI** is an iterate of [2026-10-26-profiles-onboarding](../2026-10-26-profiles-onboarding/requirements.md): same `/profiles/:email` screen, plus a **This job** card when the job query is present.
- **Chrome reads questions, it does not apply.** One window per job, then close. `submit: false`.
- **Eligible is per job.** Maya can be eligible for Job A and ineligible for Job B if B asks something her saved profile still lacks.
- **Do not duplicate the editor on Company apply.** The picker stays a compact list. Missing values are entered on Profiles.
- **Questions live with this feature**, keyed by job URL. Do not add columns to the job-link catalog to make this easier. Job description text is not a questions-table column; optimize-resume stores it.
- **Saved answers live on the customer** (`application_answers` + passport fields). Later jobs reuse them.
- **Back is obvious.** One **Back to saved jobs** control at the top of the picker. Profiles shows **Back to this job** when opened from Complete profile.
- **Draft picks, not applications.** Checked customers are remembered for this job. They are not marked applied until a later spec.
- **Start apply stays off.** Checking people only remembers the pick.
- Human still owns Submit when apply exists ([mission.md](../mission.md)).
- Node + SQLite stay the control plane. Headed Playwright is the reader ([tech-stack.md](../tech-stack.md)).
