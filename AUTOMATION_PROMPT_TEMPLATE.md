# Reusable prompt: automate job applications for a new company

Copy this, fill in the two blanks, and send it as-is.

---

Automate job applications for **`<COMPANY NAME>`** using this link:

`<JOB OR CAREERS PAGE LINK>`

Follow this workflow, in order:

1. **Identify + dry-run scrape.** Figure out the ATS (Workday, Greenhouse, Lever, iCIMS, etc.) from the link. Do a dry run that scrapes open roles matching my background from `profiles.json` (or just the single linked role, if that's all I gave you). List what you found before doing anything else — don't apply to anything yet.

2. **Manual debug pass with claude-in-chrome.** Open the real application flow in Chrome and click through it once, start to finish, by hand. Inspect every field's HTML (`data-automation-id`/`name`/`id`), every dropdown's actual options, every button, and the resume/file upload input. Do **not** submit. This is reconnaissance for step 4 — note the exact selectors and page structure.

3. **Ask me what you don't know — once, up front.** Batch into one set of questions: free-text essay fields, company-specific screening questions, current employer/education details, preference-style fields ("how did you hear about us," relocation, etc.), or anything ambiguous. Don't guess on factual or personal data — ask. This is the one step that can't be skipped or automated away (see note at the bottom).

4. **Write the automation.** Extend the existing `company_apply/` framework (`profiles.json` for my data, `custom_answers.json` for exact-match Q&A, `company_apply/<ats>.py` for the fill logic) to handle this company, using what you learned in step 2.

5. **Unit-test the tricky fields, then iterate to a clean run.** Don't just run the whole flow blind — test the fields that are likely to break (custom dropdowns, repeatable sections like work history/education, file uploads, free-text areas) individually where practical. When something fails, diagnose the actual cause (don't guess-patch), fix it, and re-test — repeat until a full run reaches Review with no wrong or missing fields. This loop runs on its own; you don't need to be in it.

6. **End-to-end test, stop before Submit.** Run it through a real application — every step through Review — but pause right before the final Submit click and wait for me. Use the same `PAUSE_BEFORE_SUBMIT` signal-file pattern already in this codebase (touch a `.signal` file to approve, `.signal.stop` to reject) so I can approve from the terminal without going through you each time.

7. **Review before submit.** At the pause point, tell me what's filled in (or let me check the browser myself). If I want changes, make them and re-verify before I approve. Only submit after I explicitly approve — never assume approval from a previous job carries over.

8. **Then scale it.** Once one application has gone clean through to Review, apply the same script to the rest of the matching roles, still pausing before every individual submit unless I tell you to stop pausing.

Standing rules (don't relitigate these each time):
- Never guess on EEO/demographic/background questions — no silent "yes" or "no" defaults. If unmatched, ask or leave it for review rather than fabricating an answer.
- Data accuracy over speed — a wrong field (name, address, work history, EEO answers) is worse than a slow run.
- Resume comes from the path I give you for this company; don't assume the global default in `resumes.json` applies — check it actually exists.
- If two sources of my data disagree (e.g. an old resume vs. what I told you last week), stop and ask — don't silently pick one.

## Where this stops being automatic (read this once, not every time)

Steps 1, 2, 4, 5, 6, and 8 run without you — dry run, site recon, writing the fill code, unit-testing and iterating until it's clean, and end-to-end testing up to the Submit button all happen on their own.

Two things structurally can't be automated away, and I won't pretend otherwise:
- **Step 3, the unknown-field questions** — free-text answers and personal/career facts I don't already have. I can't invent truthful answers; guessing here means false information going out under your name.
- **Step 7, the final submit** — it's irreversible and goes to a real company. Every company's form has surfaced at least one bug or data problem the first time through this process — the pause-before-submit is what catches it before it goes out wrong, not after.

So: semi-automation with two mandatory human touchpoints (answer the unknowns once, approve each submit), not fully unattended end-to-end.
