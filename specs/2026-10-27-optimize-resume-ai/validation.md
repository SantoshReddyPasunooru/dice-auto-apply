# Validation — Optimize resume using AI (Phase 1, fourth spec)

Merge when an admin with no coding background can do this in the dashboard, with no terminal.

## Checklist

1. Log in as admin. Company apply → saved job → Pick customers (Chrome may read the posting once). An **Eligible** customer still has **Optimize resume** on that row (not only a checkbox). Ineligible rows keep **Complete profile**. Either path opens the **This job** card with **ATS score: N%** and **Optimize resume**. Opening the same customer from **All customers** (no job in the link): no ATS score, no Optimize resume.
2. Score uses **this** customer’s resume and **this** job’s **technical keywords** — not EEO text, not “we believe”, not another person, not another posting. A fluff-heavy posting with a few real tools is scored on those tools. No resume: ordinary message to set a resume below; Optimize stays off. A resume that uses `ml` where the JD says `machine learning` (or any alias pair) still gets a match. A posting with a “Requirements:” section gives its keywords double weight vs. “Preferred:” keywords. A keyword appearing in 2+ bullets scores higher than one that appears only once.
3. Click **Optimize resume**. This job shows **Creating the new resume. This can take a minute.** (button **Optimizing resume…**). Then **Saving the file on your Desktop…** Then a new technical ATS (aim 90–95% if the person has related skills) and **Resume saved on your Desktop** still on This job. **Open new resume** appears and opens that Desktop file. Profile default resume is still the old file. If it fails: **Could not create the new resume. Try Optimize resume again.** on This job; button is clickable again; no new Desktop file.
4. **Role relevance:** next to the ATS score the header shows **· Fit N%**. For a customer whose background is unrelated to the job (e.g. a frontend developer applying for an ML research role), the score is < 25% and a red banner appears: "⚠ Role mismatch — …". **Optimize resume** is disabled. Clicking **Undo** removes the banner and re-enables Optimize. For a matched candidate the badge shows in muted text with no banner.
5. **Open new resume** (or Finder): `project resume` → this person’s name → this company → this role → a new resume file. Phone, links, client names, **role titles**, and **dates** match the old resume. Most bullets (**about 75%**) are unchanged. Missing technical keywords that this person actually has were woven into some client/project bullets. A keyword that appeared in only one bullet before Optimize now appears in at least one more bullet (depth improved).
   **Grouped diff**: after Optimize resume, clicking the "N bullets updated" toggle shows the changed bullets grouped by employer or project section (e.g. "Acme Health · Healthcare AI/ML Engineer · Jan 2020–Present") with a before column and an after column per group. Bullets under the same employer are in the same group; bullets from a different employer or the Projects section appear in a separate group. A section header label with a left-accent border separates each group. Bullets with no detectable context show under "Other".
6. Company apply **Today’s jobs**: today’s row is there (time, customer name, job title, link). Count includes this job. Another day still lists older rows when picked. This list does not say they were submitted.
7. Optimize again for the same job: a new Desktop file and a new table row. Catalog still has one job link. Pick customers eligibility is unchanged. Chrome does not open from Profiles if the JD was already stored.
8. This job always shows a **Job description** box when a job is in the link. The card is compact: helper sits under the box, buttons sit under the content, no large empty band. If Chrome already grabbed the posting, the box is **already filled**. There is room to add a few sentences; **Save job description** keeps those sentences. If the JD was never stored: **Check this job again** and an empty box. Empty save says “Paste the job description first.” **Open new resume** is hidden until a Desktop file exists. If the model fails: no Desktop file, no history row, error on This job as in item 3.
9. No fill on the company site. No Submit. No Dice. **Start apply** stays off.

## Automated

Existing job-link, pick-customers, profile, and fill tests stay green. New tests:

- JD store is keyed by job URL and is not a `job_links` column
- A stored JD for a job URL is returned so This job can prefill the box
- Extra sentences saved on that JD are what ATS / Optimize use
- A pasted JD for a job URL is reused for ATS and Optimize and is not a `job_links` column
- ATS score uses only that customer’s resume text
- ATS ignores EEO / soft-skill fluff and scores technical keywords only
- ATS synonym aliases: `ml` in JD matches `machine learning` in resume (and vice versa) — score is higher with alias match than without
- Optimize freeze-list (dates, role titles, client names, phone, links) is unchanged in the output
- At most 25% of bullets differ from the source
- A second ATS pass still stays inside the original 25% budget
- A successful optimize writes a history row with job URL, local path, title, and timestamp
- A failed chat writes no row and no file
- Customer A’s optimize does not read customer B’s resume
- No job query does not expose Optimize resume, Open new resume, or the Job description box
- Today’s jobs lists only that day’s rows by default
- Optimizer sends `[EXTEND]` annotations (not `[SKIP]`) when all bullets are already tech-heavy — no all-SKIP lockout
- Optimizer calls the LLM when keywords are shallow (present in < 2 bullets), not only when they are absent

### Hard eligibility gates checklist

- [ ] A candidate with `years_experience: 4` against a JD requiring `10+ years experience` → `rejected: true`, `ats: null`, LLM not called
- [ ] A US candidate against a JD "must be authorized to work in Canada" → `rejected: true`, `ats: null`, LLM not called
- [ ] A CS-background candidate against a JD requiring BSEE → LLM sets `background_mismatch: true` → `rejected: true` even when `relevance_score` is high
- [ ] A fully-remote JD with a country mention → location gate does **not** fire
- [ ] A candidate with `years_experience: 0` → experience gate always passes (unknown experience)
- [ ] A well-matched candidate (right country, enough years, right domain) → all gates pass, normal ATS + `Fit N%` shown, no rejection banner

## Not done if

- Chrome failed to read the JD and This job has no Job description box, so ATS / Optimize stay blocked
- Chrome stored a JD but This job hides the box or leaves it empty, so the admin cannot see it or add sentences
- ATS score is missing on This job when a resume and JD exist (Chrome or pasted)
- ATS still counts EEO / “we believe” / soft-skill prose, so a real tech resume cannot reach ~90%
- ATS does not apply synonym aliases — `ml` in the JD and `machine learning` in the resume count as a miss
- ATS does not distinguish required vs. preferred keywords — a “bonus: Excel” keyword counts the same as “required: Python”
- ATS does not reward breadth — a keyword in 1 bullet scores the same as a keyword mentioned across 3 bullets
- Role relevance score (`Fit N%`) is never shown next to ATS on This job
- A mismatched background (score < 25%) has no rejection banner and Optimize is still available
- A rejected job has no **Undo** button, so the admin cannot re-enable Optimize
- After a successful optimize, This job has no **Open new resume** (or it does not open the new Desktop file)
- This job wastes a large empty column / band around the JD box and buttons
- Optimize is running or failed and This job has no status line, so the admin cannot tell a wait from an error
- An Eligible customer on Pick customers has no way to open Optimize resume (checkbox only)
- Optimize changes dates, role titles, client names, phone, or links
- Most of the resume is rewritten (more than ~25% of bullets)
- Optimize returns 0 changes for a tech-heavy resume (all bullets have 3+ keywords) when keywords are still missing or shallow
- Optimize returns 0 changes when ATS is < 100% but all JD keywords appear in the resume exactly once — shallow keywords not targeted
- New file is not on the Desktop under person / company / role
- No table row (job link, local path, date/time, title) after a successful optimize
- Today’s jobs cannot show today’s prepared jobs
- Default profile resume is overwritten without the admin choosing that
- Optimize opens Chrome from Profiles when the JD is already stored
- This slice ships parallel apply, human Submit, applied/skipped flags, or Dice
- Experience gate fires on a candidate with `years_experience: 0` (unknown experience should always pass)
- Location gate fires on a "fully remote" JD even when a country is mentioned
- A CS/software background is rejected for a tool/stack mismatch (not a domain barrier) via `background_mismatch: true`
- `background_mismatch: true` from LLM does not result in `rejected: true` (must auto-reject)
- Hard gate rejection does not write to `job_link_assessments` (must be stored so gaps reporting works)
- After optimize, the "N bullets updated" diff shows all changed bullets in one flat list with no grouping, so the admin cannot tell which employer section each change belongs to
- Diff groups are missing section/employer headers, so the context of each changed bullet is not visible
- All changed bullets for different employers appear in the same group ("Other") even when the resume has detectable section headers
