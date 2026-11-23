# Validation — Company apply, job links (Phase 1, first spec)

Merge when an admin with no coding background can do this in the dashboard, with no terminal.

## Checklist

1. Log in as admin. Open **Company apply** from Home or the sidebar. This is not the old placeholder-only page. Badge says Ready.
2. Paste a real job link. **Save job**. It appears under Saved jobs in ordinary words (link or title), not a database id. Count updates.
3. Paste the **same** link again. Still one row, not two. Message: “That job is already saved.”
4. Go to Profiles, then back to Company apply. The saved job is still there (loaded from the database). Search still finds it.
5. Click the saved job so it is the current posting. Helper: “This job is ready.” **Pick customers** is visible. No Chrome window opens. No apply starts. No Fill with AI on this list.
6. Selecting the job still does not open Chrome or start apply. Customer checkboxes are not on this list. Do not click Submit on a live form. Do not run Dice.
7. A second customer can use the same saved job later without pasting the URL again (Pick customers / Complete profile / Optimize resume are other specs; this check is “the link is still in Saved jobs”). **Today’s jobs** shows resumes prepared. **Today’s runs** shows apply runs started from Pick customers with customer name, job title, status, and Open/Try again/Stop buttons.
8. Start apply from Pick customers navigates here. Under **Today’s runs**: rows appear for each customer — customer name, job title, status (Opening Chrome…, Filling…, Ready — open to review). Count says “N run(s) today.” Day picker defaults to today. No run IDs or internal session strings.

## Automated

Existing profile tests stay green. Job-link tests stay green: saving a URL persists; listing returns it after a fresh read; the same URL is not duplicated; the row has no customer email ownership; non-admin cannot save.

## Not done if

- Admin must edit `profiles.json` or the terminal to keep a job URL
- The saved link is owned by one customer and cannot be reused
- Saving or selecting a link opens a headed tab or starts fill
- This slice ships customer multi-select, Fill with AI, parallel apply, or Dice on `/companies`
- Field questions, saved answers, job descriptions, ATS scores, or Desktop resume paths are stored as columns on the job-link catalog
