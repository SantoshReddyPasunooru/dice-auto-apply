# Build plan — one reviewable milestone at a time

**Approved for staged implementation. See implementation-status.md for evidence and remaining milestones.**

## Milestone 1 — Establish the real baseline

Use the current CVS application and authorized customer data. Identify which fields have saved answers, which have no confirmed answer, and which are failing because of browser controls.

Create repeatable examples of each failure. Keep application submission disabled. Record the present completion rate and intervention count; do not invent a success target from untested assumptions.

**Show you:** the exact failures and missing facts, with screenshots and no passwords or verification codes exposed.

## Milestone 2 — One browser owner and dependable state

Bring sign-in, Gmail verification, form filling and navigation under one controller. Make the live monitor read-only. Preserve customer isolation, progress, cancellation and account history.

**Show you:** Stop prevents further actions; restart resumes without duplicates; monitoring cannot change the active field or tab unexpectedly.

## Milestone 3 — Reliable field handling and independent checking

Handle text, native/custom dropdowns, search lists, radio/checkbox choices, dates, uploads and repeated records. Fix saved-answer matching. Add bounded alternatives and inspect actual accepted values.

**Show you:** the troublesome Country, source, phone-device and radio controls work repeatedly when confirmed answers exist. Missing consent is correctly distinguished from failed selection.

## Milestone 4 — Add reasoning and visual recovery

Give the decision-making model the task, customer facts, page structure, screenshot and recent results. Let it choose from bounded browser actions. Use screenshots when normal page controls fail, including scrolling the correct list and re-reading options.

Validate every action against the current browser and independently check the result. A model may propose an action but cannot redefine facts or the final Submit boundary.

Compare stronger models using the same examples. Present results and costs before selecting a new provider for normal use.

**Show you:** recovery succeeds on known failures and pauses honestly on unknown facts, ambiguous choices or security challenges.

## Milestone 5 — Complete the CVS application through final review

Run the entire flow: Start → customer browser → employer sign-in/account verification → Apply Manually → all application pages → final review.

Ask for genuinely missing information in the portal, save it at the correct scope, then continue automatically. Show AI drafts at review. Never click Submit.

**Show you:** repeated successful preparations using the agreed test cases, with verified answers and a complete action history.

## Milestone 6 — Reliability checks and cautious expansion

Test two customers separately, another job at the same employer, interruptions, slow loading, rerenders and changed layouts. Only then try another employer.

Keep the previous working release available if a change fails. Preserve customer data and application history during changes.

**Show you:** results for every acceptance check, remaining limitations, model costs and supported employer variations.

## Work we should stop doing

- Adding one-off selector patches without regression examples.
- Treating a few passing tests as proof the complete bot works.
- Increasing model spend before identifying the actual failure.
- Making the admin repeatedly approve ordinary filling actions.
- Using screenshots alone to certify account identity or accepted answers.
