# Requirements — Company apply, job links (Phase 1, first spec)

## Context

Roadmap Phase 1 starts here. Admins are ESL and non-coders. They already paste a job URL by hand. That URL must live in SQLite so a **new customer** can use it later without pasting again. Pick customers and Fill with AI already consume this catalog. This spec still owns only the catalog and the selected posting.

## In scope

- Company apply home at `/companies` (not a placeholder)
- Paste a job link and save it
- Reusable catalog in SQLite: not owned by a customer
- List saved jobs from the database; pick one as the current posting
- Same URL saved twice stays one row
- Keep the **Pick customers** handoff on the selected job (control lives here; the picker is the next spec)
- Allow **Today’s jobs** on this home screen as a handoff to [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/requirements.md)
- Admin-only write

## Out of scope

- Listing, searching, or checking **customers** ([2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/requirements.md))
- Storing this posting’s field questions, eligibility, or picks on the catalog table
- **Complete profile**, This job missing questions, **Fill with AI** ([2026-10-26-ai-fill-job-answers](../2026-10-26-ai-fill-job-answers/requirements.md))
- Job description, ATS score, **Optimize resume**, Desktop files, prepare-history table ([2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/requirements.md))
- Headed tabs, fill on the company site, heartbeat, Now line
- Human Submit / HITL review
- Marking applied / skipped for the day
- Dice apply (Phase 2)
- Auto-Submit on any ATS
- Admin applying as themselves
- Redis, LangGraph runtime, Playwright MCP
- Editing [docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md](../../docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md)

## Decisions

- **Reusable catalog.** The saved URL is shared. It is not tied to the first customer. Later customers and later features reuse it.
- **This folder = job links + selected posting.** Pick customers is [2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/requirements.md). Fill with AI is [2026-10-26-ai-fill-job-answers](../2026-10-26-ai-fill-job-answers/requirements.md). Optimize resume is [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/requirements.md). Later folders still: independent tabs; leftover fields on the page; human Submit; close and record for the day.
- **Handoff, not ownership.** **Pick customers** may sit on this list. Clicking it must not make this folder open Chrome or list people.
- **Do not widen `job_links`.** Questions, picks, answers, JD text, ATS scores, and Desktop paths belong in the features that own them.
- Human still owns Submit when apply exists ([mission.md](../mission.md)).
- Node + SQLite stay the control plane ([tech-stack.md](../tech-stack.md)).
