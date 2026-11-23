# Validation — Max fill reiteration (Phase 1, subphase 5b)

Merge when an admin with no coding background can start apply, watch the fill progress, and immediately see which fields still need their attention — all without touching the terminal.

## Checklist

1. Open Company apply. Select a saved job. Pick an eligible customer. Click **Start apply**. The tab opens in Chrome. The dashboard shows status **Filling** while the passes run.
2. After filling, the dashboard shows either **Waiting** (all required fields filled) or **Needs input** (some fields could not be filled automatically). Never an error for a partially filled form.
3. **Happy path — all filled:** Open the Chrome tab. Every required field has a value. The admin can review and click Submit without typing anything extra. The dashboard shows no leftover badge.
4. **Partial fill path:** The dashboard run row shows a badge like "3 fields left". Clicking it reveals the field names in plain words ("Work authorization", "Sponsorship required", "How did you hear about us?"). No database keys. No JSON. No IDs.
5. The Chrome tab is still open after the fill loop ends. The partially filled form is intact. The admin can fill the remaining fields by hand and then click Submit.
6. The fill ran up to 4 passes and stopped — it did not loop forever or leave Chrome hanging.
7. A timing-miss field (a field that was in the playbook but didn't fill the first time) was retried on the next pass and filled correctly.
8. A gap field (a field not in the original stored questions) was sent to the AI, which proposed a value. That value now appears in the form. Opening the customer's profile shows the proposed answer was saved, so a second run for the same job finds it without calling the AI again.
9. Two customers run in parallel. Each has its own fill loop. One finishing early (all filled on pass 1) does not affect the other's remaining passes.
10. The fill passes counter in the dashboard row ("Pass 2/4" or similar) matches the actual number of iterations that ran.

## Automated

Existing independent-tabs tests stay green. New tests in `backend/test/max-fill-reiteration.test.js`:

- All required fields filled on pass 1 → `fill_passes: 1`, `leftover_fields: null`, status `waiting`
- Two timing misses (label in playbook, field was empty after pass 1) → filled on pass 2 → `fill_passes: 2`, `leftover_fields: null`, status `waiting`
- One answer gap → LLM proposes → answer saved on customer → field filled → `fill_passes: 2`, `leftover_fields: null`
- Saved gap answer reused on second run → LLM not called again → `fill_passes: 1` or `2`, no new AI call
- Three fields still empty after all 4 passes → `fill_passes: 4`, `leftover_fields: ["Field A","Field B","Field C"]`, status `needs_input`
- `scanEmptyRequiredFields` returns only required and empty fields; optional fields and already-filled fields are not in the list
- `buildRetryPlaybook` produces a valid playbook string that `fillFromPlaybook` can consume without error
- LLM is called once per pass for all gap fields together, not once per field
- `fill_passes` and `leftover_fields` columns exist on `apply_runs` and survive a schema migration on an existing DB

## Not done if

- The fill still stops after the first pass with no retries
- The Chrome tab is closed automatically after max passes (it must stay open)
- Leftover fields are shown as raw database column names or JSON keys instead of plain labels
- The LLM is called for timing-miss fields (fields that already have a saved answer)
- Gap answers are not saved on the customer, so the next run for the same job calls the LLM again
- The fill loop runs more than 4 passes
- Two parallel customers share fill state or one's loop affects the other
- Status stays `filling` after the loop ends — it must update to `waiting` or `needs_input`
- Auto-Submit is added as part of this subphase
- Human Submit UI or close-and-record logic is added here (those are Phase 1.6 and 1.7)
