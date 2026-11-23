# Requirements — AI fill this job’s missing answers (Phase 1, third spec)

## Context

Roadmap Phase 1 continues here. Pick customers already shows **Complete profile** and Profiles already lists **this posting’s missing questions**. Admins are ESL and non-coders. They review the same resume and personal details the model can read. **Fill with AI** should write those answers; the admin reviews, edits if needed, and **Save**s. Saved answers reuse on later jobs when the question is the same or similar. Human still owns Submit on company ATS.

## In scope

- **Fill with AI** on the Profiles **This job** card when missing questions are listed
- **Save** on that same card, next to Fill with AI (same persist as Save profile)
- Admin-only API: this customer + this job URL → proposed answers for **every missing fillable question**
- Context: Apply Passport, extra details, optional EEO, saved application answers, default resume text
- Reuse this customer’s saved answers when the new question is the same **or similar** (not keyed only to one job URL)
- Instant rules (no model wait): acknowledgements / consent / certify-true-and-accurate → Yes; hybrid / in-office N days → Yes with relocation justification when free text
- OpenRouter for remaining questions, including skill/experience confirmations and “describe your experience” fields, answered from resume + profile the way the admin would
- Proposed values land in the same This job / passport fields; **Save** persists on the customer; later jobs reuse
- Dropdown answers must match stored options
- Plain-English error when the model cannot fill the rest; reused + rule-based answers still return
- Consume pick-customers gaps (no Chrome from this feature)

## Out of scope

- Auto-saving without the admin clicking **Save**
- Opening Chrome, filling the live ATS, or clicking Submit
- Changing eligibility math, job-link catalog, or the picker list
- Changing Apply Passport’s 20 keys, extra documents, or add/edit/delete customer
- Filling cover letters / why-this-company / tell-us-about-yourself essays on this card
- ATS score, Optimize resume, Desktop files, JD grab ([2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/requirements.md) may add those controls on this card)
- One headed tab per customer, HITL Submit, close/record
- Dice apply
- Admin applying as themselves
- Redis, LangGraph runtime, Playwright MCP, vector search
- Editing [docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md](../../docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md)

## Decisions

- **This folder = Fill with AI + review/Save + reuse similar answers.** Gaps and eligibility stay in [2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/requirements.md). The **This job** card stays an iterate of [2026-10-26-profiles-onboarding](../2026-10-26-profiles-onboarding/requirements.md). ATS / Optimize resume stay in [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/requirements.md).
- **Bot prepares, admin reviews and saves.** Fill with AI proposes. Save stores. Later fill on the ATS still does not auto-Submit ([mission.md](../mission.md)).
- **Same brain as the admin.** The model uses this customer’s resume and saved details. Experience confirmations and “describe your experience with X” are fillable, not leftover for the admin to invent from the same sources.
- **Reuse similar questions on later jobs.** Saved answers live on the customer (`application_answers`). A later posting that asks the same topic should not make the admin type it again.
- **Acknowledgements are not an LLM problem.** Yes / matching option immediately. Certify-true-and-accurate counts as acknowledgement.
- **Hybrid office presence is Yes.** Justify from **open to relocation** when the control can take a sentence. Dropdowns stay Yes-like options only.
- **One customer.** Never mix another person’s resume or answers into the proposal.
- **Reuse OpenRouter wiring.** Do not add a second LLM client. Do not mention keys or model names in the UI.
- Node + SQLite stay the control plane ([tech-stack.md](../tech-stack.md)).
