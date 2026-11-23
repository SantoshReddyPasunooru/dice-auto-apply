# Plan — Max fill reiteration (Phase 1, subphase 5b)

This subphase adds **up to 4 fill passes** (1 initial + 3 retries) to each independent Chrome tab opened by subphase 1.5. Between passes the fill re-scans every visible field, classifies each empty required field as a timing miss or an answer gap, and retries with the right strategy. After the final pass, leftover required fields are stored on the run and surfaced to the admin in plain words.

No auto-Submit. No changes to Pick customers, Profiles, or Dice. Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md). Node + SQLite + Playwright CLI. Do not add Redis, LangGraph, or Playwright MCP.

Independence: this spec consumes `applyRunService.js`, `playbookFill.js`, `jobAnswerFill.js`, `applyRunModel.js`, and the `apply_runs` SQLite table from [2026-10-28-independent-tabs](../2026-10-28-independent-tabs/plan.md). It **must** add two new columns to `apply_runs` (`fill_passes`, `leftover_fields`). Update `schema.sql` and `database.js` migrations before editing `applyRunModel.js`.

---

## 1. Schema changes

**`backend/src/db/schema.sql`** — add two columns to `apply_runs` after `tab_index`:

```sql
fill_passes   INTEGER NOT NULL DEFAULT 0,
leftover_fields TEXT
```

**`backend/src/db/database.js`** — append to `migrateSchema()`:

```js
ensureColumn(db, 'apply_runs', 'fill_passes', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn(db, 'apply_runs', 'leftover_fields', 'TEXT');
```

---

## 2. `applyRunModel.js` — extend `updateRun`

Add `fill_passes` and `leftover_fields` to the `updateRun` handler:

```js
export function updateRun(id, { status, error, tab_index, fill_passes, leftover_fields } = {}) {
  // existing SET clauses ...
  // add:
  //   fill_passes = COALESCE(?, fill_passes)    (pass fill_passes ?? null)
  //   leftover_fields = COALESCE(?, leftover_fields)  (pass JSON string or null)
}
```

Also expose these columns in `listRuns` and `getRun` selects (they already use `SELECT *` so no change needed there).

---

## 3. `playbookFill.js` — add `scanEmptyRequiredFields`

New exported function that reads the current state of the form and returns labels of required fields that have no value:

```js
export function scanEmptyRequiredFields(runCli, session) {
  // 1. Use runCli([`-s=${session}`, 'probe-submit']) to get the list of
  //    remaining required labels (existing probeSubmit helper already does this).
  // 2. Also call runCli([`-s=${session}`, 'form-fields']) to get all visible
  //    field labels + current values (existing readFormFields / tab snapshot).
  // 3. Return { required: string[], all: { label, value, role }[] }
  //    where required = labels that are both required AND currently empty.
}
```

If `probeSubmit` is already implemented as a synchronous CLI call, reuse it directly. Do not open a new Chrome tab.

---

## 4. `jobAnswerFill.js` — add `proposeGapAnswers`

New function that calls the LLM for a specific set of missing field labels (gap fields that have no saved answer):

```js
export async function proposeGapAnswers(person, questions, { chat } = {}) {
  // questions: [{ label, role, options }] — only gap fields, not timing misses
  // Reuse proposeJobAnswers({ questions, profile: person, resumeText, savedAnswers, chat })
  // Returns { answers: { [label]: value }, warning }
  // Save proposed answers via upsertAnswers(person.id, toSave, 'ai')
  // Return { answers, warning }
}
```

This reuses the exact same LLM call path as `fillJobAnswers` — no new prompt, no new LLM setup.

---

## 5. `applyRunService.js` — multi-pass fill loop

This is the core change. Replace the single `fillFromPlaybook` call with a reiteration loop:

```js
const MAX_FILL_PASSES = 4;

async function launchRun(run, job, person, questions, { batchSession, isFirst } = {}) {
  await new Promise((resolve) => setImmediate(resolve)); // yield HTTP response
  try {
    applyRunModel.updateRun(run.id, { status: 'opening' });

    // ... build playbook, open/tab-new Chrome (unchanged) ...

    applyRunModel.updateRun(run.id, { status: 'filling' });
    waitForForm(runCli, batchSession);

    // === REITERATION LOOP ===
    let passCount = 0;
    let leftoverLabels = [];

    for (let pass = 0; pass < MAX_FILL_PASSES; pass++) {
      passCount = pass + 1;

      // Pass 1: full playbook fill. Passes 2-4: targeted retry playbook.
      if (pass === 0) {
        fillFromPlaybook({ session: batchSession, playbook });
      } else {
        // Re-build a targeted playbook from retryAnswers only (timing + gap answers)
        const retryPlaybook = buildRetryPlaybook(retryAnswers, job, person);
        fillFromPlaybook({ session: batchSession, playbook: retryPlaybook });
      }

      // Wait for the form to settle before scanning.
      sleep(1500);

      // Re-scan all visible fields.
      const { required: stillEmpty, all: allFields } = scanEmptyRequiredFields(runCli, batchSession);

      if (!stillEmpty.length) {
        leftoverLabels = [];
        break; // All required fields filled — done early.
      }

      if (pass === MAX_FILL_PASSES - 1) {
        // Final pass — record whatever is still empty.
        leftoverLabels = stillEmpty;
        break;
      }

      // === Classify misses for the next pass ===
      const storedAnswers = buildAnswerMap(playbook); // label -> value from original playbook
      const timingMisses = stillEmpty.filter((label) => storedAnswers.has(label));
      const gapLabels    = stillEmpty.filter((label) => !storedAnswers.has(label));

      // Timing misses: keep same answer, just retry on next pass.
      const retryAnswers = new Map(timingMisses.map((label) => [label, storedAnswers.get(label)]));

      // Answer gaps: ask LLM once per pass for all gap fields at once.
      if (gapLabels.length) {
        const gapQuestions = gapLabels.map((label) => {
          const field = allFields.find((f) => f.label === label) || {};
          return { label, role: field.role || 'textbox', options: field.options || [] };
        });
        const proposed = await proposeGapAnswers(person, gapQuestions);
        for (const [label, value] of Object.entries(proposed.answers || {})) {
          retryAnswers.set(label, value);
        }
      }
    }
    // === END REITERATION LOOP ===

    applyRunModel.updateRun(run.id, {
      fill_passes: passCount,
      leftover_fields: leftoverLabels.length ? JSON.stringify(leftoverLabels) : null,
      status: leftoverLabels.length ? 'needs_input' : 'waiting',
    });

  } catch (error) {
    applyRunModel.updateRun(run.id, { status: 'error', error: String(error?.message || error) });
  }
}
```

Helper `buildRetryPlaybook(retryAnswers, job, person)` — builds a minimal playbook string with only the retry fields. It follows the same playbook format as the full playbook so `fillFromPlaybook` can consume it without changes.

Helper `buildAnswerMap(playbookText)` — parses a playbook markdown string and returns a `Map<label, value>` of all field answers in it.

Add import at the top of `applyRunService.js`:
```js
import { proposeGapAnswers } from './jobAnswerFill.js';
import { scanEmptyRequiredFields } from './playbookFill.js';
```

---

## 6. API — expose leftover fields on run list

`GET /api/apply-runs` already returns all columns via `SELECT *`. No route change needed. The frontend reads `leftover_fields` (JSON string) and `fill_passes` from each run row.

---

## 7. Frontend — Today's runs leftover badge

On the Company apply page (`CompanyApplyPage.jsx`) where "Today's runs" is displayed, update each run row:

- **Status badge**: add `needs_input` as a new tone (warning/yellow). Label: "Needs input".
- **Leftover fields pill**: when `leftover_fields` is non-null, show a small badge e.g. `3 fields left`. Clicking it expands a list of the field labels in plain words so the admin knows exactly what to fill by hand before clicking Submit.
- **Fill passes**: optionally show `Pass N/4` in muted text so the admin can see how many retries happened.

---

## 8. Tests

New test file: `backend/test/max-fill-reiteration.test.js`

Key cases:
- All fields filled on pass 1 → `fill_passes: 1`, `leftover_fields: null`, status `waiting`
- Two timing misses → resolved on pass 2 → `fill_passes: 2`, `leftover_fields: null`
- One answer gap → LLM proposes → saved on customer → field filled on pass 2
- Answer gap answer saved to customer → second run on same job reuses it without LLM
- 3 fields still empty after 4 passes → `fill_passes: 4`, `leftover_fields: ["Field A","Field B","Field C"]`, status `needs_input`
- `scanEmptyRequiredFields` returns only required empty (not optional or already filled)
- `buildRetryPlaybook` produces a valid playbook that `fillFromPlaybook` can consume

---

## 9. Check and stop

1. Walk [validation.md](validation.md) as a non-coder would.
2. Confirm max 4 passes run, not more.
3. Confirm the tab stays open after max passes (never auto-closed).
4. Confirm leftover fields are listed in plain English in the dashboard — no IDs, no database keys.
5. Confirm LLM is only called for gap fields, not for timing misses.
6. Confirm gap answers are saved on the customer and reused on the next run for the same job.
7. Confirm no auto-Submit. Admin still clicks Submit on the company form.
8. Do not implement human Submit UI (Phase 1.6) or close-and-record (Phase 1.7) here.
