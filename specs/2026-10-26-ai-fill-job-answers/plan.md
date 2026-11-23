# Plan — AI fill this job’s missing answers (Phase 1, third spec)

This folder is **Subphase 3 only**: on **This job** missing questions, the admin clicks **Fill with AI**. The model answers the way the admin would: it looks at **this customer’s resume, Apply Passport, extra details, and saved answers**, then writes a value into every missing fillable field. The admin **reviews**, edits if needed, and **Save**s. Those answers live on the customer and **reuse on later jobs** when the question is the same or similar. No fill on the company site. No Submit. No Chrome.

The admin and the model share the same sources. Do not leave skill, experience, or “describe your experience” fields blank for the admin to invent from the same resume.

The UI is for an **ESL, non-coder admin** who applies **for customers** (never for themselves) and handles a **large number of applications each day**. Plain words. Obvious buttons.

Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md), [specs/roadmap.md](../roadmap.md). React + Node + SQLite. OpenRouter through the existing chat helper (`OPENROUTER_API_KEY`, same models as today). Reuse resume text + answer proposal helpers. No Redis. No LangGraph. Do not edit the frozen explore/replay spec. Do not auto-Submit.

Independence: this feature owns the fill-answers API, **Fill with AI**, reuse of similar saved answers, and the **Save** control on the This job card. It **must** change Profiles so that card can Fill with AI, show **Save** next to it, and persist answers on the customer. Update [2026-10-26-profiles-onboarding](../2026-10-26-profiles-onboarding/plan.md) first, then Profiles code. Consume stored questions and gaps from [2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/plan.md). Do not reshape the picker, job-link catalog, or Dice. Do not open Chrome from Profiles. **ATS score** and **Optimize resume** on this same card are owned by [2026-10-27-optimize-resume-ai](../2026-10-27-optimize-resume-ai/plan.md) — that spec may add those controls here; this folder does not compute ATS or write Desktop resumes.

## UI for customers, ESL, high volume

1. Copy talks about **this job**, **this customer**, **Fill with AI**, **Save**, and review. Never model names, tokens, prompts, or `OPENROUTER_API_KEY`.
2. On the **This job** card, when questions are still missing, **Fill with AI** and **Save** sit together at the **top** of that card. While fill runs: **Filling answers…** Optimize-resume may also show **ATS score** and **Optimize resume** on this card (including when they are already ready for this job).
3. Helper: “Review the answers, then Save. Later jobs can reuse them.”
4. **Save** on this card is the same save as **Save profile** (mapped fields + extra answers on this customer). Fill with AI does not save by itself.
5. Errors in ordinary English: “Could not fill these answers. Try Fill with AI again.” Do not show stack traces or API status codes.
6. Opening the customer with no job query still has no This job card, no Fill with AI, and no extra Save on a missing-questions card.

## 1. Fill with AI, then the admin reviews and Saves

The missing-question list already exists. This spec fills every fillable field, then the admin confirms.

1. **Fill with AI** is on the **This job** card when that card lists missing questions. It is admin-only. It does not appear on **All customers** with no job in the link.
2. Click sends this **customer** and **this job URL**. The API loads **this job’s missing questions** from the pick-customers gaps (no Chrome).
3. It reads that customer’s Apply Passport, extra details, optional EEO, **all saved application answers**, and default resume text (`extractResumeText`). It does not read another customer.
4. It returns a proposed value for **each** missing fillable question, keyed by the form’s own labels. The page puts those values into the same inputs the admin would type. Mapped passport fields update the usual fields. Unmatched questions update the This job answers.
5. The admin may edit any field. Then **Save** (top of This job, same action as Save profile) writes mapped fields and extra answers on **this customer**. Fill with AI does **not** save by itself.
6. After Save, gaps reload as today. If nothing remains, the card says they are ready for this job. **Back to this job** still returns to Pick customers.
7. Resume missing stays a Resumes-card message. Fill with AI does not invent a second upload.

## 2. Reuse similar saved answers, then rules, then the model

Answer in this order. Stop at the first usable value.

1. **Reuse on this customer.** If this person already has a saved answer for the **same or similar** question, use it. Match exact label, the stored question key, or close wording (same topic after stripping “please confirm / please describe / is required for this role”). Example: a saved “describe your experience with Ads Ranking” reuses on a later job that asks to confirm Ads Ranking experience, or the reverse for a Yes/No confirm when the saved text supports Yes. Do not store answers only for one job URL. Dropdowns still must land on a stored option.
2. **Instant rules** (no model wait):
   - Acknowledgement / consent / certify-true-and-accurate: **Yes**, or the matching option (`Yes`, `I agree`, `Accept`).
   - Hybrid / office-presence (including San Francisco or New York, four days a week): **Yes**. Dropdown: Yes-like option. Free text: short Yes plus justification from **open to relocation**.
   - EEO-style leftovers (I identify as, sexual orientation): saved EEO / profile value, else decline / prefer-not-to-say. Do not invent a demographic.
3. **Everything else the admin would type from the resume.** Remaining missing questions go to OpenRouter (`chatOllama` / `chatDeepSeek` as already wired). That includes skill/experience **confirmations** and **describe your experience** fields (Ads Ranking, targeting, and similar). The prompt uses this customer’s profile JSON, **full resume text** (not only a few snippets if the resume is short enough to send), saved answers, and the leftover labels + options. Instruct the model to answer as the admin would from those sources: confirm Yes when the resume supports the skill; write a short experience description from the resume; do not leave those fields empty. Temperature 0. JSON keys are the exact question labels.
4. If the field has stored options, the value must be one of those options (or empty). Do not paste a paragraph into a Yes/No dropdown. For a Yes/No experience confirmation, pick **Yes** when the resume or a reused answer supports it.
5. Human-only leftover (**cover letter, why this company, tell us about yourself, essay**) stay off this card. Do not treat “describe your experience with X” as an essay.
6. If OpenRouter is missing or fails: still return reused answers, instant rules, and hybrid Yes. Tell the admin the rest could not be filled, in plain words. They can type those or try **Fill with AI** again.

## 3. Check and stop

1. Walk [validation.md](validation.md) as a non-coder would.
2. Confirm Fill with AI does not open Chrome, does not fill the company ATS, and does not click Submit.
3. Confirm **Save** on This job stores answers on the customer, a later job with a similar question can reuse them without the admin typing again, and Pick customers can mark them eligible without a second Chrome.
4. Stop. Do not implement Optimize resume, parallel tabs, human Submit, close/record, or Dice.
