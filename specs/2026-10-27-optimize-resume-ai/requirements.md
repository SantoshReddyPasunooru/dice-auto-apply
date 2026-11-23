# Requirements — Optimize resume using AI (Phase 1, fourth spec)

## Context

Roadmap Phase 1 continues here. Job links, Pick customers, and Fill with AI already exist. Admins are ESL and non-coders. For each customer + job they need the posting’s **job description**, an **ATS score** against that customer’s resume, and a one-click **Optimize resume** that only retunes some bullets. The new file lands on the Desktop in a folder the admin can find. A separate table remembers each optimize so **Today’s jobs** can be listed. Human still owns Submit on company ATS.

## In scope

- Grab **job title + job description** from the saved job link (same headed Chrome read as Pick customers, `submit: false`); store in this feature’s table keyed by job URL
- **This job** always shows a **Job description** box when a job is in the link; Chrome-grabbed / stored JD is already in the box; the admin can add a few sentences (no short character cap) and **Save job description**; if Chrome left it empty they paste there
- **ATS score** is technical-keyword overlap only (tools, languages, platforms, methods from this JD vs this resume + skills). Not every word in the posting. Shown on **This job**. Aim **90–95%**. Score uses:
  - **Synonym aliases** — bidirectional map so `ml` ↔ `machine learning`, `k8s` ↔ `kubernetes`, `js` ↔ `javascript`, etc. count as one keyword
  - **Required / preferred tier weighting** — keywords that appear in a "required / must have / minimum qualifications" section count 2× the weight of keywords in "preferred / nice to have / bonus" sections; untiered keywords default to preferred weight
  - **Bullet depth multiplier** — a keyword present in 2+ bullets scores 1.3× vs. 1.0× for a keyword in only 1 bullet, rewarding breadth across the resume
- **Role relevance score** (`Fit N%`) shown next to ATS. One LLM call per job–customer pair (cached in DB). If the score is < 25%, the system **auto-rejects** the pairing: a banner warns the admin and **Optimize resume** is disabled. Admin can click **Undo** to clear the rejection and re-enable Optimize.
- **Three hard eligibility gates (deterministic)**: experience gap (`required > resume_years + 2`), country mismatch, and LLM background/domain mismatch. Gates 1–2 skip the LLM call; gate 3 extends the existing LLM call with two new JSON fields (`background_mismatch`, `mismatch_reason`). Any gate rejection sets `rejected = 1` in `job_link_assessments` and returns `ats: null`.
- **Optimize resume** on that same card (with Fill with AI / Save), including when the person is already ready for this job; it adds missing technical keywords into the 25% bullet budget using extend-or-swap (never substitutes existing keywords); also deepens **shallow** keywords (present in < 2 bullets) to improve the depth multiplier
- Visible Optimize status on **This job** (creating / saving / saved / error) so the admin can tell a wait from a failure
- **Open new resume** on This job after a Desktop file exists; opens that file on this computer
- Compact This job layout: no large empty band, helper under the JD box, buttons in one row
- New resume file is always **`.docx`** (`{personName}-{stamp}.docx`). When source is `.docx`: XML-patch approach — copy source, swap only the changed bullet text runs inside `word/document.xml`, keep every `<w:pPr>` and `<w:rPr>` (font, size, bold, italic, alignment, indent, spacing, numbering) intact; the output looks identical to the source except for the rewritten bullet text. When source is `.pdf` or `.txt`: plain unstyled `.docx` fallback via the `docx` npm package.
- Only client/project **bullet points** may change; at most **25%** of bullets rewritten; **75%** stay verbatim
- **Grouped before/after diff**: after Optimize resume, the changed bullets are shown grouped by employer/client and project section (e.g. "Acme Health · Healthcare AI/ML Engineer · Jan 2020–Present"), with a before column and an after column per group. Each group header is derived from the context lines above the bullet in the resume (pipe-separated meta lines, WORK_META labels, or plain headings). Bullets with no detectable context appear under "Other".
- Two allowed operations per changed bullet: **extend** (add keyword into the existing sentence, keep every existing keyword) or **swap** (replace the weakest bullet in that employer block with a new sentence demonstrating the missing keyword). Extend is preferred; swap only when technologies genuinely cannot coexist in the same sentence.
- **Extend validation (code-side):** every technical keyword in the original `from` bullet must appear in the `to` bullet. If any is missing, the change is discarded before it is applied.
- **LLM skipped only when depth is already maxed:** the model is called as long as any JD keyword is either absent from the resume or present in fewer than 2 bullets. If every keyword is absent: add them. If every keyword is present but shallow (< 2 bullets): ask the model to deepen them. Only when all keywords appear in 2+ bullets is the LLM call skipped entirely.
- Frozen: dates, role titles, client/company names, phone, email, links, name, education, all paragraph/run formatting
- Target technical ATS **90–95%** without breaking freeze or 25% cap; show the real score if the cap or missing real skills stop the climb
- Save the new file under `Desktop/project resume/{person}/{company}/{role}/`
- SQLite table: job link, job title, company, customer, local resume path, ATS before/after, date, time
- **Today’s jobs** report on Company apply (today by default, other days on request)
- Admin-only. One customer. This job only.

## Out of scope

- Replacing the customer’s default resume automatically
- Changing Fill with AI answer logic, eligibility math, or who gets a checkbox (Eligible rows add **Optimize resume** as a link only)
- Adding JD / ATS / file path columns to `job_links`
- Filling the live ATS or clicking Submit
- Marking applied / skipped (later close-and-record)
- Independent tabs, Dice, legacy Resume tailor
- Inventing employers, titles, dates, or a second career
- Admin applying as themselves
- Redis, LangGraph runtime, Playwright MCP, vector DB
- Editing [docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md](../../docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md)

## Decisions

- **This folder = JD + ATS + Optimize resume + Desktop file + prepare-history + Today’s jobs.** Fill with AI stays [2026-10-26-ai-fill-job-answers](../2026-10-26-ai-fill-job-answers/requirements.md). The **This job** card stays an iterate of [2026-10-26-profiles-onboarding](../2026-10-26-profiles-onboarding/requirements.md). Chrome read stays an iterate of [2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/requirements.md). Catalog stays [2026-10-26-company-apply](../2026-10-26-company-apply/requirements.md).
- **Chrome reads the JD with the questions first.** One window per job. Profiles does not open Chrome when the JD is already stored. This job always shows the **Job description** box filled with that stored text. The admin can add a few sentences and save. If Chrome left the box empty, they paste. Same table, same job URL, reused for later customers.
- **Optimize status stays on This job.** Working, saved, and error are all on that card next to the button. Do not bury them under another card. Plain words only — no model names.
- **ATS is technical keywords only.** Languages, tools, platforms, methods. Drop EEO, company mission, and soft-skill prose from the score. That is how 90–95% stays reachable without rewriting the whole resume. Synonym aliases, tier weighting, and depth multiplier all apply at score time (see In scope).
- **Role relevance is gated on a single LLM call.** The result is stored in `job_link_assessments` keyed by `(job_url, profile_email)`. Subsequent loads reuse the cached row — no second LLM call. The `Fit N%` badge is shown next to the ATS score. Auto-reject threshold is < 25%; admin can undo per-pairing.
- **Open new resume** opens the latest Desktop `.docx` for this customer + this job. It does not upload it as the default resume.
- **This job stays compact.** Helper under the JD box. No unused second column. Buttons sit under the content.
- **Bullets only.** Role names and dates never move. That is the product promise to the customer.
- **25% cap is hard.** Do not rewrite the whole resume to hit 95%. Only add a JD tool word when this resume or saved skills already show related work.
- **No substitution.** The model must add keywords, not swap them. An extend change that removes any existing technical keyword from `from` is rejected by the code before it reaches the resume.
- **LLM skipped only when every keyword is deep.** The optimizer skips the LLM call only if every JD keyword appears in 2+ bullets (depth 1.3×). If any keyword is absent or appears in only 1 bullet (shallow), the LLM is called with separate lists: missing keywords to add and shallow keywords to deepen. The prompt tells the model which bullets to focus on ([EXTEND] / [SWAP] annotations); when all bullets are already tech-heavy the annotation falls back to [EXTEND] for all so the model can still choose where to add depth.
- **Optimize is not applied.** The history table is “jobs we prepared a resume for.” Submit still belongs to the human later ([mission.md](../mission.md)).
- **Default resume stays.** The Desktop file is for this job. The admin can upload it later if they want it as default.
- **Reuse OpenRouter wiring.** Do not add a second LLM client. Do not mention keys or model names in the UI.
- Node + SQLite stay the control plane ([tech-stack.md](../tech-stack.md)).
