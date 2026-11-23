---
name: updating-changelog
description: >-
  Keep CHANGELOG.md in the project root with headings for dates. Use when the
  user invokes this skill, asks to update the changelog, or wants changelog
  work before merging.
disable-model-invocation: true
---

# Updating changelog

I want to keep a CHANGELOG.md in the project root, with headings for dates. If no changelog, examine git commits and add bullets for each date. Then, as we work, we will manually invoke this skill before merging.

Do not run this skill unless the user invoked it (or clearly asked to update the changelog / prepare it before merge).

## Path and shape

- File: `CHANGELOG.md` at the **repo root** (next to `README.md`).
- Title: `# Changelog`
- One heading per day, newest date first: `## YYYY-MM-DD`
- Under each heading, user-facing bullets (`- ...`). One idea per bullet. Plain English. No commit hashes, no `WIP`, no merge-commit noise.

```markdown
# Changelog

## 2026-10-26

- Admin can change a customer email on the profile screen
- Extra documents (visa, EAD card, driver license) upload on the customer profile

## 2026-10-17

- Add per-user dashboard plan
```

## Workflow

Copy this checklist and complete it in order:

```
Changelog:
- [ ] 1. Read existing CHANGELOG.md (or note it is missing)
- [ ] 2. Collect git history for dates and bullets
- [ ] 3. Write or update CHANGELOG.md
- [ ] 4. Show the user what changed; do not commit unless asked
```

### 1. Read what exists

If `CHANGELOG.md` is present, keep every existing date heading and bullet. Only add missing dates or new bullets. Never rewrite history that is already recorded.

### 2. Collect dates from git

Run from the repo root:

```bash
git log --date=short --pretty=format:'%ad%x09%s' --no-merges
```

Group commits by `%ad` (the heading date). Skip merge commits. Skip empty subjects.

**If there is no changelog:** add a heading for **each** commit date (newest first) and a bullet for each commit that day. Turn the subject into a short bullet (drop conventional prefixes like `feat:` / `fix:` if the rest of the sentence is clear).

**If the changelog exists (before merge):** do not rebuild the whole file. Add or extend headings for dates not yet covered:

- commits on this branch that are not already reflected
- the actual work being merged (diff vs the base branch, e.g. `main`), even if not committed yet

Prefer one heading for **today** (`YYYY-MM-DD`) for the current merge, plus any older missing dates. Do not duplicate a bullet that already exists under that date.

### 3. Write bullets

- What a human would notice: behavior, screens, APIs, not file lists.
- Customer/admin language when the change is dashboard/profile work.
- No secrets, tokens, passwords, or `.env` values.
- No “misc”, “updates”, or “various fixes” as the only text.

### 4. Stop

Save `CHANGELOG.md`. Tell the user the dates you added or extended. Do not create a commit or PR unless they asked.

## Red flags

- Inventing work that is not in git or the current diff
- One giant heading (week, month, “Unreleased”) instead of dates
- Replacing the file instead of appending
- Running this on every chat without being asked
