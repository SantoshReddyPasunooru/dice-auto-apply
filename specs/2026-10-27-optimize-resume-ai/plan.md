# Plan — Optimize resume using AI (Phase 1, fourth spec)

This folder is **Subphase 4 only**: for **this customer** and **this job**, grab the job description from the saved job link, show an **ATS score** (this resume vs that JD), and let the admin click **Optimize resume**. The new file only rewrites some **bullet points** under clients and projects. Names, titles, dates, phone, and links stay as they are. Save the file on the Desktop and remember it so today’s jobs can be listed later. No fill on the company site. No Submit. No Dice.

The UI is for an **ESL, non-coder admin** who applies **for customers** (never for themselves) and handles a **large number of applications each day**. Plain words. Obvious buttons.

Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md), [specs/roadmap.md](../roadmap.md). React + Node + SQLite. OpenRouter through the existing chat helper. Headed Playwright only if this posting’s description is not stored yet (same read style as Pick customers, `submit: false`). No Redis. No LangGraph. Do not edit the frozen explore/replay spec. Do not auto-Submit.

Independence: this feature owns JD storage for a saved job URL, ATS score, **Optimize resume**, the Desktop file, the prepare-history table, and **Today’s jobs**. It **must** change three other features so the admin can see score + Optimize on the card they already use, and so Chrome can grab the JD once with the questions:

1. [2026-10-26-profiles-onboarding](../2026-10-26-profiles-onboarding/plan.md) — **This job** card is compact (little empty space). It shows ATS score, a filled **Job description** box, **Optimize resume**, status, and **Open new resume** after a Desktop file exists.
2. [2026-10-26-ai-fill-job-answers](../2026-10-26-ai-fill-job-answers/plan.md) — Fill with AI section is that same card; score + Optimize sit with Fill with AI / Save. This folder owns those controls, not fill-answers.
3. [2026-10-26-company-apply-pick-customers](../2026-10-26-company-apply-pick-customers/plan.md) — the one Chrome read of this posting also stores the **job description** (and title if missing). **Check this job again** refreshes it. Eligible rows keep a checkbox **and** an **Optimize resume** button that opens This job (Complete profile stays on ineligible rows).
4. [2026-10-26-company-apply](../2026-10-26-company-apply/plan.md) — **Today’s jobs** on the Company apply home lists rows from this feature’s table. Do not put JD, ATS, or file paths on `job_links`.

Do not reshape eligibility math, Fill with AI answers, Resume tailor (legacy), or Dice. The picker only adds **Optimize resume** on Eligible rows so a complete profile can still open This job. Do not open Chrome from Profiles if the JD is already stored.

## UI for customers, ESL, high volume

1. Copy talks about **this job**, **this customer**, **ATS score**, **Optimize resume**, and **Today’s jobs**. Never model names, tokens, prompts, or file-system jargon in the main sentence. After save, say the file is on the Desktop in ordinary folders (person, company, role).
2. On the **This job** card (Complete profile with a job in the link), keep the layout **tight**: title, link, ready line, **ATS score: 62%**, Job description box (full width, helper directly under it), short freeze line, status, then one button row. Do not put the helper in a second column. Do not leave a large empty band above the buttons.
3. Helper under the box: “This is the job description we grabbed. Add a few sentences if you need to, then Save job description.” Freeze line: “We only change some bullet points. Names, titles, and dates stay the same.”
4. After optimize: new score (aim **90–95%** on **technical keywords**). Status on This job: **Resume saved on your Desktop.** Button **Open new resume** opens that Desktop file. Do not replace the profile’s default resume unless the admin uploads it later.
5. Errors in ordinary English, on This job: “Could not read this job. Check this job again or paste the job description.” “Paste the job description first.” “This person needs a resume first.” “Could not create the new resume. Try Optimize resume again.” “Could not open the new resume.”
6. No job in the link: no ATS score, no Optimize resume, no Job description box.
7. **Today’s jobs** on Company apply: compact list for **today** (time, customer name, job title, link). Count. Search. A day picker so yesterday’s rows are still there. This is the report source. It does **not** mean Submit happened.

## 1. Grab the job description from this job link

1. Consume the saved job URL from the catalog. Do not use the legacy Resume tailor screen.
2. When Pick customers (or **Check this job again**) opens this posting in headed Chrome (`submit: false`), also read the **job title** and **job description** from that page. Store them in **this feature’s** table keyed by job URL (`job_descriptions`). Not as columns on `job_links`. Not mixed with form questions.
3. Coming back reuses the stored JD. Do not open Chrome from the This job card if the JD is already there.
4. **This job always shows a Job description box** when a job is in the link (ready or not). If Chrome already stored a JD, that text is **already in the box** — do not make the admin paste the posting again. The box is tall enough to read the posting and add a few sentences. Do not put a short character cap on it. Helper when filled: “This is the job description we grabbed. Add a few sentences if you need to, then Save job description.” Button: **Save job description**. Saving writes the whole box (grabbed text plus any extra sentences) to the same `job_descriptions` row for this job URL (not on `job_links`, not on the customer). ATS and Optimize use that saved text.
5. If the box is still empty after Chrome (Greenhouse apply embeds often have no JD): keep **Check this job again**. Helper: “Paste the job description here if Chrome could not read it.” Empty save: “Paste the job description first.” Later customers on this job reuse the saved JD — the box opens already filled for them.
6. One customer’s ATS never uses another job’s JD. A saved JD for this URL is the same posting for every customer.

## 2. ATS score (technical keywords only)

The score is **not** “every leftover word in the posting.” That old overlap pulled in EEO, company mission, and soft-skill prose, so honest tech resumes sat at ~10–20%. ATS here means: pull **technical keywords** from this JD, then see how many of those appear in this customer’s resume (and listed skills).

1. Use **this customer’s default resume** text (`extractResumeText`) plus their saved skills. No other customer. Stored JD only.
2. From the JD, keep **technical keywords**: languages, libraries, frameworks, tools, platforms, cloud, data stores, methods, certifications, and named systems (examples: Python, SQL, Tableau, Excel, AWS, Kubernetes, LLM, RAG, ranking, targeting, machine learning). Multi-word tech phrases count as one keyword.
3. Drop fluff from the score: EEO / DEI boilerplate, company history, “we believe”, generic English, and standalone soft-skill lines (communication, motivation, interpersonal, self-starter) unless they are a named method or tool.
4. **Synonym alias expansion.** Before matching, resolve each keyword through a bidirectional alias map: `ml ↔ machine learning`, `dl ↔ deep learning`, `nlp ↔ natural language processing`, `cv ↔ computer vision`, `k8s ↔ kubernetes`, `sklearn ↔ scikit-learn`, `js ↔ javascript`, `ts ↔ typescript`, `ci/cd ↔ continuous integration`. A keyword is present if it or any of its aliases appears in the resume blob.
5. **Required vs. preferred tier detection.** Scan the JD text for tier markers: lines/sections starting with `required:`, `must have:`, `minimum qualifications:`, or `requirements:` mark the 300 characters after them as required; `preferred:`, `nice to have:`, `bonus:`, `plus:`, or `desired:` mark preferred. Keywords found within a required window get 2.0× weight; preferred and untiered keywords get 1.0× weight.
6. **Bullet depth multiplier.** For each matched keyword, count how many distinct extracted bullets contain it. 2+ bullets → 1.3× multiplier; 1 bullet → 1.0×; absent → 0. This rewards breadth across the resume.
7. **Weighted formula** (when required keywords exist):
   - `max = Σ(2.0 × 1.3 for each required kw) + Σ(1.0 × 1.3 for each preferred kw)`
   - `actual = Σ(2.0 × max(depth, 1.0) for matched required) + Σ(1.0 × max(depth, 1.0) for matched preferred)`
   - `ATS = round(100 × actual / max)`
   - When no required keywords are detected, fall back to simple presence ratio (original behaviour).
8. Show **ATS score: N%**. Load when the This job card opens. After **Optimize resume**, show the new score (and the old as “was N%”).
9. No resume on the customer: no score. Point at the Resumes card. Do not invent a second upload.

### 2a. Role relevance gating

After computing ATS (and only once per job–customer pair), a separate LLM call assesses background fit:

1. Send the first ~800 chars of the resume, first ~600 chars of the JD, and up to 200 chars of saved skills to DeepSeek via OpenRouter. Prompt asks for `{relevance_score: 0–100, job_category, resume_category, rejection_reason}`. Return only JSON.
2. Store the result in a new SQLite table `job_link_assessments` keyed by `(job_url, profile_email)`. Subsequent loads return the cached row — no second LLM call.
3. If `relevance_score < 25`, set `rejected = 1` in that row automatically. Return `rejected: true` and `rejection_reason` in the score API response.
4. On the frontend: show `· Fit N%` next to the ATS score. When `rejected`, show a **rejection banner** above the JD toggle: “⚠ Role mismatch — {rejection_reason}”. Disable **Optimize resume** while rejected.
5. Admin can click **Undo** on the banner: calls `DELETE /api/profile/job-resume/reject`, sets `rejected = 0`, re-enables Optimize.
6. On LLM/parse failure, default to `{relevance_score: 50, rejected: false}` — never auto-reject due to a transient error.

## 2b. Hard eligibility gates

Before ATS scoring or LLM calls, three deterministic gates can reject a pairing early:

**Gate 1 — Experience gap** (`jobEligibilityGates.js`, pure function):
- Parse the JD for year requirements (`5+ years`, `3-5 years experience`, etc.) using regex + context window.
- If `required_years > candidate.years_experience + 2` → rejected, `ats: null`, LLM skipped.
- Skip gate when `years_experience === 0` (unknown) or no year requirement found.

**Gate 2 — Country mismatch** (`jobEligibilityGates.js`, pure function):
- Detect a specific country requirement in the JD (skip if "fully remote" or no location context).
- Compare against candidate's country (from `data_json.country` → `person.country` → `person.location`).
- If countries differ → rejected, `ats: null`, LLM skipped.
- Skip gate when either country is undetermined.

**Gate 3 — Background/domain mismatch** (LLM, extends existing relevance call):
- LLM prompt extended with two new JSON fields: `background_mismatch` (true only for hard domain barriers: wrong engineering discipline, IC vs management/P&L, medical licence) and `mismatch_reason`.
- When `background_mismatch: true`, auto-set `rejected = 1` even if `relevance_score` is high.
- Stored in `job_link_assessments` as `background_mismatch INTEGER` and `mismatch_reason TEXT`.

All rejections write to `job_link_assessments` so `getJobGaps()` sees them without change.

## 3. Optimize resume (bullets only)

Admin clicks **Optimize resume** on This job. Admin-only. This customer + this job URL only.

The admin must never wonder whether the new resume is still being created or the backend failed. Keep a **status line on This job** for the whole run:

- After click, while the new file is not ready yet: button **Optimizing resume…** and status **Creating the new resume. This can take a minute.**
- When writing the Desktop file: **Saving the file on your Desktop…**
- When the file and history row exist: **Resume saved on your Desktop.** Button returns to **Optimize resume**. Show **Open new resume**.
- If the model or save fails: **Could not create the new resume. Try Optimize resume again.** Button returns to **Optimize resume** so they can retry. No Desktop file, no history row.
- Do not leave a silent wait. Do not hide the error under another card.

1. Read the default resume (keep structure: clients/employers, roles, dates, projects, bullets, header, education, links).
2. **Never change:** legal name, phone, email, URLs, client/company names, **role titles**, **dates** (start, end, months, years), education, visa lines, and any non-bullet header. The new file must keep those strings exactly.
3. **May change only:** bullet **points** under each client/role and bullet **points** under projects. Goal: add **missing technical keywords** from this JD into real work so the technical ATS lands **90–95%**.
4. **Keep 75% of the previous bullets as they were.** Change at most **25%** of all resume bullets. Do not add a large new block of bullets. Do not rewrite the whole resume.
5. Do not invent employers, titles, dates, or degrees. Only add a technical keyword when this resume or the saved skills already show related work. If they have no evidence for a tool, leave that keyword unmatched and keep the honest score.

### 3a. Keyword targeting — missing and shallow

Before calling the LLM, compute two lists:

- **Missing keywords** — JD keywords absent from the resume blob entirely (same alias-aware check as ATS).
- **Shallow keywords** — JD keywords present in the blob but appearing in fewer than 2 bullets (depth < 1.3). These are already on the resume but not reinforced enough to earn the depth multiplier.

The LLM is called when either list is non-empty. Both lists are passed in the prompt with separate headings so the model knows which to add from scratch and which to merely deepen. Only when every keyword is already at depth 1.3+ is the LLM call skipped.

**Bullet annotation** — each bullet is labelled before sending:
- `[SKIP]` — 3+ tech terms already; avoid spending budget here (unless every bullet would be SKIP, in which case all are promoted to `[EXTEND]` so the model can still add depth)
- `[EXTEND]` — 1–2 tech terms; good candidate to weave in a new keyword
- `[SWAP]` — 0 tech terms; a filler bullet that can be replaced

The prompt instructs the model: "focus your changes on [EXTEND] and [SWAP] lines only."

### 3b. Two allowed operations — extend or swap

Every change the model returns must be one of exactly two operations. Include an `"op"` field in the JSON so the code can validate each change correctly.

**Extend (preferred):** Add the missing keyword into the existing sentence where it fits naturally. Keep every technical keyword already in the original bullet — do not remove or replace any. The `to` bullet must contain all technical keywords from the `from` bullet plus the new keyword woven into the grammar of the sentence.

> `from`: "Built APIs using Python FastAPI and Docker"
> `to`: "Built and deployed APIs using Python FastAPI, Docker, and Kubernetes for container orchestration"
> `op`: "extend"

**Swap (only when the technologies genuinely cannot coexist):** If the missing keyword belongs to a domain the existing bullet has no connection to, the model may instead write a brand-new bullet that demonstrates the missing keyword using evidence from the same employer's work context, and designate the least-important bullet from that same employer section as the one being removed. The `from` is that weak bullet; the `to` is the new sentence. The `to` must not repeat a technology keyword already present in one of the other bullets that is not being changed (avoid stuffing the same keyword into two bullets).

> `from`: "Participated in daily standups and sprint planning with the team"  ← weakest bullet in that employer block
> `to`: "Built ranking features using LLM embeddings and A/B testing to improve recommendation relevance"
> `op`: "swap"

Return JSON with this shape:
```json
{"changes": [{"op": "extend", "from": "exact original line", "to": "rewritten line"}, ...]}
```

**Early exit:** If the missing keyword list is empty, return `{"changes": []}` immediately. Do not rewrite any bullet.

### 3c. Code-side validation after the LLM responds

Before applying any change to the resume text, the code validates each item the model returned:

- **extend**: every technical keyword that appears in `from` must also appear in `to`. If any keyword present in `from` is missing from `to`, discard that change entirely — do not apply it.
- **swap**: the `to` must not be blank and must contain at least one of the missing keywords. The `from` must be an actual bullet in the resume. If either check fails, discard that change.
- Any change where `from === to` (normalized) is silently dropped.
- The 25% cap is enforced after validation — changes that pass validation are applied in order until the cap is reached.

### 3d. Second pass and honest scoring

6. Reuse OpenRouter (`chatDeepSeek` primary, `chatOllama` fallback). Temperature 0. Give the model only the **missing technical keywords list** and the **bullets list** — not the whole JD. If the model fails: keep the old resume, show the This job error, do not write a Desktop file or a history row.
7. After the new text exists, score it on the same technical-keyword list. If it is under 90% and the 25% budget is not yet exhausted, one more pass on unused bullets is allowed with the remaining missing keywords. If freeze, the 25% cap, or missing real skills block 90%, keep the honest score. Do not break existing keywords or drop dates to chase 95%.

## 4. Save on the Desktop and remember the row

1. **Output is always `.docx`.** Filename: `{personName}-{stamp}.docx`. Do not overwrite the profile resume on disk.

   **Source is `.docx` — XML-patch approach (preserve all styles):**
   - Copy the source file bytes to the output path.
   - Open the copy as a zip; read `word/document.xml`.
   - Walk every `<w:p>` paragraph. Concatenate its `<w:r><w:t>` text nodes to reconstruct the paragraph’s full plain text.
   - For each paragraph whose plain text matches a changed bullet’s `from` string (after normalizing whitespace): keep `<w:pPr>` untouched (alignment, indent, spacing, numbering symbol — the visual structure stays identical). Collapse all `<w:r>` runs inside that paragraph to a single `<w:r>`: take `<w:rPr>` from the first existing run (font, size, bold, italic, color), set `<w:t xml:space=”preserve”>` to the `to` text. Do not touch any other paragraph.
   - Write the patched XML back into the zip and save. Result: the new `.docx` is the source file with only the bullet text swapped — every font, size, bold/italic run, alignment, indentation, heading style, table, and column layout is identical to the original.

   **Source is `.pdf` or `.txt` — plain `.docx` fallback:**
   - Build a new `.docx` using the `docx` npm package from the plain extracted text. Apply the bullet changes to that text first, then write. No style reconstruction; output is readable but unstyled. This path is the fallback only.

2. Folder (create if missing):

   `Desktop / project resume / {person name} / {company title} / {role title} /`

   Person = this customer’s full name. Company = this job’s company (catalog or JD). Role = this job’s title. Safe folder names (no `/` or `:`).
3. Store one row in a **new SQLite table** (this feature, not `job_links`): job URL, job title, company, customer email/name, local resume path, ATS before, ATS after, date, time (`created_at`). This is the report table.
4. Optimizing again for the same customer + job adds a new row (keep history). It does not mark them applied.
5. After a Desktop file exists for this customer + this job, This job shows **Open new resume**. Click opens that `.docx` on this computer (Word or default app). Latest optimize for this pair. If the file is gone: “Could not open the new resume.” Hide the button until a file exists. Do not open Chrome. Do not change the default profile resume.
6. **Today’s jobs** on Company apply reads this table. Default filter: today. Admin can pick another day. Columns in ordinary words: time, customer, job, link. Count at the top. Later **close and record** can use these rows; this spec does not mark applied / skipped.

## 4b. Grouped before/after diff

After optimize finishes, This job shows a collapsible toggle: "▲/▼ N bullets updated". Opening it shows the changed bullets **grouped by employer/client and project section**, not as a flat list.

Each group header is built from context lines that appear above the bullet in the resume text:
- **Pipe-separated meta line** (e.g. `Acme Health | Healthcare AI/ML Engineer | Jan 2020–Present`) → `section · role · period`
- **WORK_META labels** (`Client: Acme Health`, `Role: Engineer`) → combined when both present
- **Plain section heading** (e.g. `Projects`) → used as section name
- **No detectable context** → group labelled `Other`

Each group renders a two-column before/after grid (existing `.resume-diff-grid` pattern). The group header uses `.diff-section-header` (bold, left-accent-border, faint background). Bullets with the same context key are kept together regardless of their position in the file.

`extractBulletsWithContext(text)` in `resumeOptimizeService.js` walks the same lines as `extractBullets` but also calls `sectionContext(lines, idx)` which scans backward from each bullet to find the nearest context line. Returns `{ line, section, role, period }[]`. The `changes` array in the optimize return now includes `section`, `role`, and `period` per entry.

## 5. Check and stop

1. Walk [validation.md](validation.md) as a non-coder would.
2. Confirm Optimize does not fill the company ATS, does not click Submit, and does not change the catalog URL.
3. **Open new resume** opens the Desktop `.docx`. The document looks identical to the source (same fonts, bold name, centered job titles, right-aligned dates, indentation, column layout). Only some bullet points under client/project sections differ; most bullets are the same. Dates, role titles, client names, phone, and links are unchanged. Every changed bullet either (a) contains all the technical keywords the original bullet had plus the new keyword, or (b) is a new sentence replacing the weakest bullet in that employer section. No existing technical keyword was removed by any change.
4. Stop. Do not implement independent tabs, human Submit, close/record applied flags, or Dice.
