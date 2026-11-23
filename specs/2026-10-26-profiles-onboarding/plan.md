# Plan — Profiles onboarding (Phase 0)

New beginner admin UI. Profiles is the only live feature this phase. Dice, Companies, and the rest of the product get **nice placeholder screens** so an ESL admin can see the whole map without running old flows.

Keep every existing screen and worker as **legacy**. Do not delete them. Do not mix them into the new nav. We will wire them back in later phases.

Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md). Stay in React + Node. No Redis, no LangGraph, no live Dice/company apply from the new UI.

## 1. Park existing UI as legacy

Today’s dashboard is the old product. Move it aside; keep the files.

1. Leave these pages in the repo, unchanged in behavior: `HomePage`, `ProfilePage`, `DicePage`, `CompaniesPage`, `FlowPage`, `GmailPage`, `LinkedInOutreachPage`, `LinkedInApplyPage`, `HandshakePage`, `ResumeTailorPage`.
2. Leave Python workers (`automation/dice`, `automation/linkedin`, `automation/handshake`, `automation/company`) and Node `flowService` as they are.
3. Move their routes under `/legacy/...` (example: `/legacy/profile`, `/legacy/dice`, `/legacy/companies`, `/legacy/flow`). Same components, new paths.
4. New sidebar does **not** list legacy. Optional small “Legacy tools” link at the bottom of the sidebar is fine if we need to open Record apply for validation.
5. Do not rewrite those pages. Later phases copy their working pieces into the new screens.



## 2. New home: one card per feature

Replace the current Home as the landing page. One place, one job. Cards only — no run buttons, no logs.


| Card                  | Status this phase | What the admin sees                                                        |
| --------------------- | ----------------- | -------------------------------------------------------------------------- |
| **Profiles**          | Ready             | “Add people. Finish Apply Passport 20/20.” Opens Profiles.                 |
| **Company apply**     | Coming (Phase 1)  | “Prefill about 95%. You click Submit.” Placeholder page.                   |
| **Dice apply**        | Coming (Phase 2)  | “Easy Apply from the dashboard. Connection per profile.” Placeholder page. |
| **LinkedIn outreach** | Later             | “Message recruiters for a profile.” Placeholder page.                      |
| **LinkedIn apply**    | Later             | “Apply on LinkedIn for a profile.” Placeholder page.                       |
| **Handshake**         | Later             | “Apply on Handshake for a profile.” Placeholder page.                      |
| **Gmail**             | Later             | “Watch replies and interviews.” Placeholder page.                          |
| **Resume tailor**     | Later             | “Fit a resume to one job.” Placeholder page.                               |


Each card uses plain words, a status badge (`Ready` / `Coming soon`), and one button: **Open** (Profiles) or **See what’s coming** (the rest).

## 3. Profiles (the real work)

This is the only screen that saves data in Phase 0. The people in this list are **customers**. The admin is the operator and is never in the list.

1. High-level list at `/profiles` (do not reuse the old `ProfilePage` layout). Compact rows, search, customer count. **Add customer** needs only name + email to start.
2. Low-level one-customer screen at `/profiles/:email`. Switching customers reloads that person’s passport, resume, and saved answers. Do not leave another customer’s values on the form.
3. Apply Passport card: everyday labels (phone, LinkedIn, work authorization). Incomplete: `Apply passport 19/20`, **Finish Profile**, missing fields in plain words. Complete: `Apply passport 20/20` and “Required answers are ready.”
4. Resume on this screen. Missing default resume: “Set a default resume below.”
5. Optional EEO and extra details in their own cards on this same page.
6. Save still writes passport keys into `application_answers` (`applyPassport.js`). Completeness gate stays: incomplete passport does not auto-fill; complete passport prefills ~95%.
7. No Dice login, no company job list, no Submit on this screen.

### Admin edit and delete

The admin owns the customer list. Edit is already the one-customer screen. Delete is a first-class action on that list.

1. **Edit:** each customer row has **Edit**. It opens `/profiles/:email`. Save on that screen updates passport, EEO, details, and resume. Same customer, same answers — no mixing.
2. **Delete:** each customer row has **Delete**. The one-customer screen also has **Delete customer**.
3. Confirm first, in plain words: `Remove Maya Chen? This cannot be undone.` Cancel leaves the customer in the list.
4. After confirm, that customer is gone from the list, from JSON, and from the database (profile, resumes, saved answers). Other customers stay as they were.
5. Admin cannot delete the admin account. Non-admins cannot delete anyone.
6. If the open customer is deleted, go back to the list.

### Change email and extra documents

Admin can fix a customer’s contact email and keep ID papers next to the resume.

1. **Email is editable** on the one-customer screen. It is not locked. Save writes the new email. The customer list row, the URL, and later apply targeting all use the new email. The old email is gone. Other customers stay as they were.
2. Cannot save an email that another customer already has. Cannot save an admin email. Message is ordinary English (“That email already has a profile”).
3. After a successful email change, stay on that customer at `/profiles/:new-email`.
4. **Other documents** card on the same screen, below Resumes. These are not the resume. Admin picks a type, then uploads a file:
   - Visa
   - EAD card
   - Driver license
   - Passport
   - Other
5. Accept PDF or photo (JPG, PNG, WebP). Show each file with its type and a **Remove** button. Files belong to that customer only.
6. Extra documents are optional. They do not change Apply Passport 20/20. The default resume still lives in the Resumes card.



## 4. Placeholder screens for the rest

Each future feature gets its own empty-but-friendly page. Same shell as Profiles. No Python run, no old log panel, no `.env` instructions.

**Dice apply (placeholder)**  

- Title: Dice apply  
- Short: “Later you will pick profiles, connect Dice, and run Easy Apply from here.”  
- Show which profile is selected (read-only). Badge: Coming in Phase 2.  
- Disabled **Start Dice apply** button. Helper text: “Not ready yet. Finish Profiles first.”

**Company apply (placeholder)**  

- Title: Company apply  
- Short: “Later you will send many company jobs through the copilot. The form fills about 95%. You still click Submit.”  
- Show selected profile + passport badge (`20/20` or **Finish Profile**). Badge: Coming in Phase 1.  
- Disabled **Start company apply** button.  
- One line: “Live company forms never auto-Submit.”  
- This is the current Companies home in the new UI. Do not load the old company picker, ATS table, or workflow logs here.

**LinkedIn outreach / LinkedIn apply / Handshake / Gmail / Resume tailor (placeholders)**  

- Same pattern: title, one-sentence purpose, selected profile, Coming later badge, disabled primary button, link back to Profiles.

Do not invent extra status boxes. One badge + one sentence is enough.

## 5. Nav for beginners

New sidebar, in this order:

1. Home
2. Profiles
3. Company apply
4. Dice apply
5. LinkedIn outreach
6. LinkedIn apply
7. Handshake
8. Gmail
9. Resume tailor

Hide the old Home “feature status / results / connections” mash-up from the new path. Connection details belong on the feature that uses them (Dice connection in Phase 2, not on Profiles).

## 6. This job’s missing questions (Company apply eligibility)

Company apply Pick customers marks a customer ineligible when **this posting** still needs answers. Complete profile must not dump the admin on the generic 20-key form with no idea what this job asked.

This is an iterate of the one-customer screen. Do not turn Profiles into Company apply. Do not open Chrome from Profiles. Consume stored questions from Pick customers.

1. **Complete profile** from a job opens `/profiles/:email` with this job in the query. The customer is still the same person. Switching customers still must not mix answers.
2. When that job query is present, show a **This job** card at the top (company or title, not an id). List **only the missing questions for this posting**, using the form’s own labels. Dropdowns use stored options when we have them.
3. Mapped questions write the usual fields (name, phone, LinkedIn, work auth, how you heard, non-compete, GitHub, resume, and the rest). Resume missing: tell the admin to set a default resume in the Resumes card below — do not invent a second upload control.
4. Unmatched required questions (hybrid yes/no, consent, and similar) get inputs on this card. **Save** writes them as saved answers on **this customer**. Later jobs reuse them. Do not store them only for one job URL.
5. Human-only leftover (cover letter, why us, essays) stay off this card. Optional EEO stays in the EEO card; it does not have to appear here.
6. **Save** on the This job card (next to **Fill with AI**) is the same persist as Save profile. After save, missing questions that now have values leave the This job card. If none remain, say they are ready for this job. Later jobs reuse those saved answers when the question is the same or similar.
7. **Back to this job** returns to Pick customers for that posting. **All customers** still goes to the list. Opening `/profiles/:email` without a job query does **not** show a This job card.
8. Admin-only. Do not fetch another customer’s answers onto this form.
9. **Fill with AI** and **Save** sit together at the top of this card (Company apply iterate: [../2026-10-26-ai-fill-job-answers/plan.md](../2026-10-26-ai-fill-job-answers/plan.md)). Fill proposes every missing fillable answer from this customer’s resume, profile, and saved answers (including experience confirmations and “describe your experience”). The admin reviews, then Save. Later jobs reuse similar saved answers. No Chrome. No Fill with AI / extra Save when there is no job query.
10. **ATS score** and **Optimize resume** sit on this same card whenever a job query is present and this customer has a resume (Company apply iterate: [../2026-10-27-optimize-resume-ai/plan.md](../2026-10-27-optimize-resume-ai/plan.md)), including when they are already ready for this job. Score is technical keywords from this JD vs this resume. Keep the card compact: helper under the JD box, no empty second column, buttons under the content. After a Desktop file exists, **Open new resume** opens it. Optimize status stays on this card. Optimize only rewrites some client/project bullets; it does not replace the default resume. No ATS / Optimize / Job description box / Open new resume when there is no job query. Profiles still does not open Chrome if the JD is already stored.

## 7. Check and stop

1. Walk [validation.md](validation.md) on the **new** Profiles screen as a non-coder would.
2. Confirm Home shows placeholders for Dice, Company apply, and the rest; those pages do not start a worker.
3. Confirm `/legacy/profile`, `/legacy/dice`, `/legacy/companies`, `/legacy/flow` still open the old screens if we need them for a later phase or for Record-apply checks.
4. Confirm Complete profile from a saved job shows **this job’s missing questions**, **Fill with AI** and **Save** sit at the top of that card, Fill proposes experience answers from the resume, Save stores them on the customer for later similar questions, **ATS score** and **Optimize resume** appear on that card when a resume exists, a compact **Job description** box is filled with the grabbed JD, **Open new resume** appears after a Desktop file exists, Optimize status stays on that card, and opening the customer without a job query still looks like the usual profile (no Fill with AI, no ATS, no Optimize, no Job description box, no Open new resume).
5. Stop. Do not implement Dice connection or company mass apply in this folder. Phase 1 job-link catalog lives in [../2026-10-26-company-apply/plan.md](../2026-10-26-company-apply/plan.md). Pick customers lives in [../2026-10-26-company-apply-pick-customers/plan.md](../2026-10-26-company-apply-pick-customers/plan.md).

