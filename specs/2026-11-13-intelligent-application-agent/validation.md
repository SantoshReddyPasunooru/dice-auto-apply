# How we will prove it works

**Proposed acceptance checks. Not claims of completed functionality.**

## The first release must demonstrate

1. One complete CVS application reaches final review without automatic submission.
2. The same saved customer data can prepare another compatible job at CVS without re-entering confirmed facts or creating another account.
3. Separate customers never share sessions or answers.
4. The bot asks only for genuinely missing or conflicting information and resumes after it is saved.
5. Final review clearly lists AI-drafted answers.

## Field checks

- Country already selected correctly: verify and close the dropdown, without clearing it.
- Correct option below the visible list: scroll inside that list, choose it and verify acceptance.
- Searchable dropdown: search, choose the exact intended option and confirm selected state.
- Wrong or ambiguous option: do not choose the first suggestion.
- Text fill does not stick: try another supported entry method and verify again.
- Yes/No and True/False: preserve their meaning and verify checked state.
- Optional SMS/WhatsApp consent: do not invent consent or block solely because an optional field is unanswered.
- Required prior-employer declaration: require that customer's confirmed answer.
- Repeated jobs and schools: keep dates and descriptions in the correct record and avoid duplicates.
- Resume upload: confirm the intended customer's selected file was attached.
- Rerender or conditional question: re-read the page and handle the new controls.

## Decision-making and recovery

- Model receives the job/customer goal and previous attempts on each decision.
- Model suggestions are checked against current browser controls.
- One component owns browser mutations; monitoring cannot race with filling.
- Failed actions are not recorded as successful answers.
- Attempts are bounded and change strategy when appropriate.
- Unknown page, conflicting facts and security challenges produce a specific human-help request.
- Wrong-password and uncertain account-creation results do not cause endless retries or duplicate accounts.

## Screenshots and portal

- Record at least six consecutive captures targeting approximately 10-second intervals.
- Confirm the portal replaces the displayed image with each new successful capture.
- Slow or failed model analysis does not stop capture.
- An old image and old advice are visibly labeled as old.
- Customer questions, choices and recovery actions match the current screen.
- Stop prevents further browser actions and monitoring for that task.

## Restart and final boundary

- Restart after a verified page: inspect and resume without duplicating records.
- Restart after account creation: continue verification/sign-in rather than create again.
- Stop during a pending action: no later queued action executes.
- Final review: bot stops and leaves Chrome open.
- Submit is never used as a validation probe or recovery action.
- A closed tab is not marked submitted automatically.

## Model comparison

Use identical cases and report:

- Correctly verified fields versus all attempted fields.
- Applications reaching final review with correct answers.
- Human interventions and their reasons.
- Incorrect actions and unsupported cases.
- Time and actual model cost per application.
- Whether failures came from missing facts, browser tools, reasoning, or checking.

Proposed minimum release bar: three consecutive end-to-end preparations across at least two customers and two compatible CVS jobs, with zero wrong-customer actions and zero automated submissions. Human help for previously unknown facts or security checks is allowed but must be counted and explained. You may change this bar during review.

No broad “Workday supported” claim until other employer variations have passed their own checks.
