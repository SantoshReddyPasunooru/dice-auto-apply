# Dice Apply Relevance Pipeline

## Goal

Stop Dice Apply from applying to off-topic jobs. Dice's keyword search still fetches candidates. The bot then applies hard rules and a local semantic score. A job is applied to only if it is possible for the candidate and similar enough to their resume or target roles.

Of 3,033 historical applications, 1,838 titles (60%) had no AI, ML, or GenAI word. Examples: Senior iOS Engineer, Java Architect, Finance Sales Operations Analyst 2.

## Design summary

Keep Dice keyword search. Add a three-step filter before Easy Apply. If the semantic step cannot run, do not apply to anything. Show a short banner on the dashboard instead of a Python traceback.

Approach chosen: embeddings with `nomic-embed-text` via Ollama, not a chat-model "is this relevant?" call, and not resume-keyword overlap alone (that is what LinkedIn Apply uses and it still lets through a Java job that mentions AI once).

## Pipeline

Fixed order. Cheap checks run first so jobs that will never be applied to are not embedded.

```
Dice search (one URL per keyword phrase)
        │
        ▼
Already applied?  → skip, no extra CSV row
        │
        ▼
Hard rules (title + description)
  • exclude words
  • clearance required
  • level not selected
  • too many years
        │
        ▼
Semantic score vs resume and vs target roles
  apply if max(score) >= threshold
  else skip — low relevance (0.41 vs resume)
        │
        ▼
Easy Apply (unchanged)
```

Skip reasons are written to `applied_jobs.csv` and the live log, for example `skipped - requires security clearance` or `skipped - low relevance (0.41 vs resume)`. Successful applies also log the score, for example `Applied: GenAI Engineer — relevance 0.71 vs resume`.

Jobs already in the history file stay skipped, as today.

## Fail-closed, with a dashboard excuse

**Before the browser opens** (login-only / Connect Dice is exempt):

1. The bot must have resume text from the profile's default resume. If it cannot read any resume text, it does not start applying.
2. The bot embeds one test string with `nomic-embed-text`. If Ollama is down or the model is missing, it does not start applying.

**If either check fails:**

- Catch the error. Do not print a traceback.
- Print one stable, human line the dashboard can show, for example:
  - `Couldn’t start Dice Apply — add a resume on Setup or Profile, then press Start again.`
  - `Couldn’t start Dice Apply — relevance check needs Ollama with nomic-embed-text. Start Ollama, run: ollama pull nomic-embed-text, then press Start again.`
- Exit non-zero so the run is recorded as failed.
- The Dice page shows that line in an error banner (same place as today's `run.error`). The live log may repeat the same line. It must not show `Traceback`.

**If embeddings fail mid-run** (Ollama dies after Start): stop applying, show the same banner, do not fall back to applying everything.

Connect Dice still works without embeddings or a resume.

## Dashboard fields

Existing fields stay: posted date, Easy Apply, experience levels, max years.

| Field | Behavior |
|---|---|
| Keywords | Comma-separated phrases. Example: `gen ai, llm engineer, machine learning`. Each phrase is its own Dice search. A job URL seen in more than one search is handled once. |
| Exclude words | Optional. Whole-word, case-insensitive match in title or description. Example: `ios, pega, sap, salesforce, clearance`. Skip as `skipped - excluded: pega`. |
| Work type | Checkboxes: Remote, Hybrid, Onsite. All three on (default) means no Dice workplace filter. |
| Posted date | Empty Any time stays empty. Do not fall back to `POSTED_DATE=ONE` from `.env`. |
| Relevance | Slider, default **0.55**, range 0.00–1.00. Apply only if score is at or above this value. |
| Target roles | Optional extra text scored against the job, besides the resume. Example: `GenAI engineer, RAG, LLM applications`. Blank means resume only. |

Start sends the existing command plus `--exclude`, `--work-types`, `--min-relevance`, and `--target-roles`. `--query` may contain comma-separated phrases. `--date` may be omitted for Any time.

The session pipe, Stop, Easy Apply wizard, and Gmail recruiter emails do not change.

## Scoring

Model: `nomic-embed-text` through Ollama Python `embed(model=..., input=list_of_texts, truncate=True)`. Response field: `embeddings`.

At run start, embed resume text (and target roles if present) **once**, with prefix `search_query: `. For each job that passed hard rules, embed `title + first 1,500 characters of the description` with prefix `search_document: `. Score is the **maximum** cosine similarity against those targets, a number in `[0, 1]`. The same job and resume always get the same score.

Default 0.55 is a starting point the user can raise or lower after reading skip lines.

If there is no resume and no target-roles text, the run stops with the resume banner above. Target roles alone are not enough; a resume is required so the score is grounded in the candidate.

## Hard rules

1. **Exclude words** the user typed, whole-word, case-insensitive, title or description.
2. **Clearance:** skip if the text requires TS/SCI, Top Secret, Secret clearance, Public Trust, or "security clearance," unless it also says clearance is not required. Existing helper: `clearance_rejection_reason` in `automation/shared/job_eligibility.py`.
3. **Title level:** existing intern / new grad / early career / entry / mid / senior / staff, plus **lead, principal, architect, manager**. If the user did not tick that level, skip.
4. **Years:** unchanged. "5+ years of experience" with max 4 → skip.

## Existing code to reuse

Do not rewrite these; wire them into `main.py`, the backend command, and the Dice page.

- `automation/dice/search.py` — `split_queries`, `build_search_url` (work types and empty posted date already handled).
- `automation/dice/relevance.py` — `RelevanceScorer`, `ensure_embeddings_available`, `RelevanceUnavailable`.
- `tests/test_dice_relevance.py` — search URL, clearance, scorer unit tests already exist.
- `automation/shared/job_eligibility.py` — `clearance_rejection_reason` exists; title levels still need lead / principal / architect / manager.

## Out of scope

- Easy Apply wizard, form filling, recruiter emails.
- LinkedIn or Handshake matching.
- Chat-model relevance.
- Changing historical CSV rows.
- Making embeddings optional.

## Verification

- Unit tests: query splitting, search URLs (Any time and work type), clearance, new title levels, scoring, and the no-embeddings / no-resume messages (no traceback in captured output).
- Backend: command includes the new flags; empty date is omitted.
- Frontend: new fields submit the payload; banner shows the excuse line when the process exits with that message.
- Offline check on historical applied titles: count how many of the 1,838 off-topic titles would now be skipped at 0.55 (script or test with a fake embedder, no live apply).
- One short real Start: banner if Ollama is missing; otherwise live log shows skip reasons and scores.
