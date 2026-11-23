# Build stages and proof required

**Approved for implementation by the user. See implementation-status.md for completed checks and remaining acceptance work.**

## Stage 1 — Assemble the task briefing

Combine the goal, current page evidence, customer facts, resume selection, answer receipts, progress and failure history into one consistent briefing.

Prove that a new screenshot does not lose the goal or recreate answered questions. Confirm that passwords/codes are excluded and different customers' data cannot mix. Show a sample briefing with private values removed.

## Stage 2 — Add decision cards without browser execution

Run the proposed model alongside the current controller and record what it would do. It does not change the page at this stage.

Compare proposed actions with expected actions for Apply, Apply Manually, a filled page, an open dropdown, hidden options, a calendar, a missing resume, unknown facts, security checks and final review. Reject proposals using nonexistent controls, invented facts or Submit.

## Stage 3 — Execute and verify routine decisions

Allow one bounded, validated action at a time through the existing browser owner. Observe immediately afterward and use independent verification before the next decision.

Prove automatic Apply, selection, typing, upload and Save and Continue on controlled browser forms. Test delayed updates, page rerenders, long forms, changed answers during analysis and a stale response arriving after Stop. No obsolete action may execute.

## Stage 4 — Add bounded visual recovery

Test failures using the same saved answer and a different supported method: scroll the correct list, inspect a group, close an accepted selection, use a calendar or locate an unclear control visually.

Verify the actual selected value and final filename. A visually plausible click is not enough. Test absent/ambiguous choices and show a useful pause rather than an incorrect selection. Demonstrate that a saved answer with a failed selection is not requested again.

## Stage 5 — Complete real applications through review

Use currently available authorized Workday jobs across FICO and at least one other employer variation. Include two separate customers and two jobs at the same employer when suitable cases are available.

Proposed release bar: three consecutive complete preparations reaching review, zero automated submissions, zero wrong-customer actions, no repeated requests for already supplied answers, and no advancement with known wrong or missing required answers/resume. Count legitimate human help for new facts or security checks rather than hiding it.

Verify final review contents, not only the page title. Check the selected resume filename, recorded drafts, page history and any unverified concerns. Test restarting after an upload, after an account-creation attempt and while paused for an answer.

## Stage 6 — Compare models and roll out gradually

Use the same examples and browser tasks for the existing model and a stronger candidate. Separate failures caused by missing facts, perception, decision-making, browser actions and verification.

Report:

| Measure | What counts |
|---|---|
| Successful action | Intended website state independently confirmed. |
| Prepared application | Correct customer/job reaches checked final review without submission. |
| Unnecessary question | User is asked for an answer that was already available and applicable. |
| Wrong action | Wrong target, unsupported fact, wrong selection or prohibited operation. |
| Recovery | A different bounded method resolves a previously failed operation. |
| Responsiveness | Time per decision and per completed preparation. |
| Cost | Reported model usage/cost per preparation, with unknown costs explicitly marked. |

Present results and provider changes for review. Keep the existing working behavior available during rollout; unsupported cases should pause clearly.

## Live portal acceptance checks

- Record at least six consecutive captures approximately ten seconds apart and visually confirm the portal replaces its image.
- A slow or failed model response does not stop capture.
- Acting/Recovering/Waiting/Review states agree with actual browser work and pending input.
- Top and bottom panels describe the same current blocker.
- Saved answers remain visible with saved/applied/verified status.
- Ordinary Next operations do not appear as mandatory approval questions.
- Stop cancels pending proposals; restart inspects before continuing.
