# Requirements — Max fill reiteration (Phase 1, subphase 5b)

## Context

Roadmap Phase 1, subphase 5 (independent tabs) is in. Chrome opens one headed tab per customer and runs a single fill pass from the playbook. In practice only 50–60% of fields are filled on that first pass. The remaining 40–50% are left empty for two distinct reasons:

1. **Timing / render miss** — the field existed in the playbook answer set but was not yet visible or interactive when the first fill ran (dropdown options not loaded, conditional section still hidden, slow SPA rendering).
2. **Answer gap** — the field label was not in the stored questions at all, or no saved value maps to it (a new required question appeared after the Chrome read, or the label wording differs slightly).

This subphase adds **up to 4 fill passes** per tab (1 initial + 3 retries). Each pass re-scans every visible field on the form. Between passes the fill waits for the form to settle. Misses are classified and retried with the right strategy. After the final pass, any remaining required fields are flagged as **manual** — the tab stays open and the dashboard shows exactly which fields the admin still needs to fill by hand.

No auto-Submit. The human still owns the Submit click. This spec only improves fill coverage before the admin reviews.

## In scope

- Re-scan **all visible form fields** after each fill pass (not just the ones we believe are empty)
- Classify each empty required field after every pass:
  - **Timing miss** — label exists in the playbook or stored questions but the fill did not stick (field is still empty). Strategy: wait 1.5 s, then retry the same saved answer.
  - **Answer gap** — label is not in the playbook and has no saved answer at all. Strategy: call the LLM once per pass with the customer's resume and profile to propose a value for each gap field. Save proposed answers to the customer so later jobs reuse them.
- Maximum **4 passes** total (1 initial + 3 retries). Configurable via `MAX_FILL_PASSES` constant.
- Stop early when 0 required fields remain empty after any pass.
- After the final pass, required fields still empty are **leftover**. Store the list of leftover labels in the `apply_runs` row as JSON.
- Dashboard ("Today's runs") shows a **leftover count badge** on each run row and expands to a plain-English list of field labels when the admin clicks it.
- Each run row already shows status `waiting` when the tab is ready for review. Add `needs_input` as a new status when leftover required fields remain after max passes.
- Timing between passes: 1 500 ms settle wait before re-scanning.
- LLM gap fill uses the same `proposeJobAnswers` / `fillJobAnswers` path already built in `jobAnswerFill.js`. One LLM call per pass (batch all gap fields together, not one call per field).
- Proposed gap answers are persisted on the customer (`upsertAnswers`) with source `'ai'` so later jobs can reuse them.
- `fill_passes` counter written to `apply_runs` so the admin can see how many iterations ran.

## Out of scope

- Auto-Submit on any ATS form
- Changing how Chrome is opened or which session is used (shared batch session stays)
- Changing the Pick customers screen or eligibility check
- Changing the Profiles screen
- Human submit UI (Phase 1.6, own spec)
- Close-and-record (Phase 1.7, own spec)
- Dice, LinkedIn, Handshake
- Redis, LangGraph, Playwright MCP
- Retrying fields that failed because the resume upload dialog appeared (upload stays manual)
- Changing the stored questions table or re-reading questions in Chrome during fill

## Decisions

- **Re-scan all, not just suspected empty.** Forms sometimes clear a filled field when another field triggers a re-render. Re-scanning everything catches that without a separate "did it stick?" check.
- **Two root causes, two strategies.** Treating every miss as a timing issue (just wait and retry) would silently skip answer-gap fields. Treating every miss as an answer gap would waste LLM tokens on fields the form simply hasn't rendered yet. Classifying first gives the right strategy to each.
- **LLM only for gaps, not for timing.** A timing miss already has a good saved answer — the problem is the form wasn't ready, not that we don't know what to say. The LLM adds cost and latency; use it only when there is genuinely no saved value.
- **One LLM call per pass, not per field.** Batching all gap fields into one prompt is faster and cheaper than calling per field. The existing `proposeJobAnswers` already batches.
- **Save gap answers on the customer.** The admin filled this question once (via AI); later jobs with the same wording should not re-ask the LLM. Persist with source `'ai'` so the admin can edit later.
- **4 passes is the ceiling.** More passes give diminishing returns and keep the Chrome tab open longer. An admin waiting for "filling" should not wait more than ~30 extra seconds.
- **`needs_input` is a terminal status for this subphase.** It means the tab is open and the form is as filled as automation can get it. The admin must fill the rest before clicking Submit. Phase 1.6 will add a leftover-field review UI on top of this status.
- **Tab stays open.** Closing the tab would lose the partially filled form. The admin needs to see it.
- Human still owns Submit ([mission.md](../mission.md)).
- Node + SQLite stay the control plane. Headed Playwright CLI is the fill driver ([tech-stack.md](../tech-stack.md)).
