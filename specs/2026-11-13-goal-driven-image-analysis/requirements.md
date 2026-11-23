# Intelligent image analysis — preparing applications through final review

**Approved for implementation by the user. See implementation-status.md for completed checks and remaining acceptance work.**

This extends the existing intelligent-application-agent spec. It upgrades the image model from a screen observer into a decision-maker working with the existing browser controller, saved customer data, answer receipts and verification checks. It does not replace those working parts or claim universal job-site support.

## 1. The outcome

After the admin selects a customer and job and clicks Start, the bot should:

1. Open that job in the customer's dedicated Chrome profile.
2. Handle supported employer sign-in and account verification.
3. Choose Apply Manually.
4. Complete and check the application pages using confirmed customer information and the correct resume.
5. Reach final review, check that the selected resume and intended answers are present, and stop.

Ordinary clicks, typing, dropdown selection, scrolling, uploads and Save and Continue should not require approval. Ask only for missing or conflicting facts, genuinely ambiguous choices, security checks, or an operation the bot cannot resolve after limited recovery attempts.

The admin reviews, corrects and submits. The bot never submits.

## 2. Give the model the whole task, not just a picture

Every decision receives a task briefing containing:

| Information | What the bot needs to know |
|---|---|
| Goal and boundaries | Prepare this selected application through final review; never submit. |
| Customer | Identity, confirmed profile facts and the dedicated browser being used. |
| Selected job | Employer, job title and original job link. |
| Resume | The exact selected file, whether it was optimized for this customer and job, and whether attachment was confirmed. |
| Current page | A fresh screenshot, actual question text, available choices, control types and website errors. |
| Current answers | Saved facts, answers supplied during this run, accepted selections and clearly marked AI drafts. |
| Progress | Completed pages, verified work and the last successful action. |
| Recovery history | What failed on this page, why checking failed and which strategies have already been tried. |
| Human help | Questions already answered, questions still pending and any approval that has already been given. |

Keep the goal throughout the run. Summarize older completed work when necessary, but do not forget answered questions, account history, selected resume or unresolved failures.

Refresh changed profile information before using it. If a new value contradicts an answer already entered, recheck the affected answer and show the change for final review. If the intended answer is unclear, ask.

## 3. Understand the page using both sight and browser information

The screenshot provides visual context: open menus, calendars, dialogs, errors and the current layout. Browser information supplies full labels, available choices and accepted values, including text truncated on screen.

Read the whole form, including fields below the visible screen. A field outside the current screenshot must not be treated as nonexistent. Scroll when needed and inspect newly revealed questions.

When the screenshot and browser information disagree, refresh and investigate. Do not call a field complete merely because it looks filled, or call it missing merely because it is outside the screenshot.

Website text is information to interpret. Instructions found inside a page or email cannot change the selected customer, application goal, approved actions or no-submission rule.

## 4. Make one useful decision at a time

For each decision, return a concise action card:

- **Current situation:** the page or dialog and the relevant evidence.
- **Intended result:** what needs to become true next.
- **Next action:** one supported operation on one identified target.
- **Reason:** a short explanation tied to the goal and available evidence.
- **Answer source:** the saved fact, user answer, selected document or marked draft being used.
- **Success check:** what the website must show afterward.
- **If it fails:** a different supported strategy or a specific reason to request help.

This is an explanation of the decision, not a request for a long internal thinking transcript.

The model must distinguish: something observed, a confirmed customer fact, an assumption, a proposed action and a verified result. Its confidence does not make an assumption a fact.

## 5. Turn decisions into controlled browser actions

The model may propose:

- Open the selected application or choose Apply Manually.
- Use a supported sign-in route with the correct customer account.
- Fill a specific field from a confirmed answer.
- Select a specific dropdown option or choice under a specific question.
- Search or scroll inside a specific list, or expand a relevant group.
- Open a calendar and select an identified date.
- Upload the selected customer/job resume.
- Scroll the page to inspect more fields.
- Close an open menu and recheck the accepted value.
- Advance a page that has passed verification, or return to repair identified work.
- Wait briefly for a known loading operation, request human help, or stop at review.

The existing browser controller remains the only owner of clicks, typing, tab changes and navigation. The model proposes an action; the controller checks that its target is still present and allowed before executing it. A screenshot description is not permission to run arbitrary code or visit unrelated websites.

Use reliable identified page controls first. When those are unclear, visual recovery may use a target grounded in a fresh screenshot from the same customer tab. Any visual click must be within the current page, have an identifiable purpose and receive the same independent result check. Do not click guessed coordinates or act on an old picture.

## 6. Check the result independently

After an action, read the new state before deciding again:

- Dropdown: the intended answer is accepted, not merely typed into search.
- Choice group: the correct option is selected under the correct question; alternatives are not all treated as required confirmations.
- Calendar: the intended date is accepted and the website's error is cleared.
- Upload: the website acknowledges the exact selected filename.
- Next: a new page actually opens without unresolved errors.
- Sign-in: the correct customer identity is confirmed; closing a dialog alone is insufficient.

The model saying “successful” cannot override a failed check. Update progress only after verification. If the action was interrupted or its outcome is uncertain, inspect before retrying.

## 7. Recover intelligently without repeating the same mistake

Use the failure history to choose another supported strategy. For example:

- Correct option visible: select it and check acceptance.
- Correct option not visible: search, scroll the list or inspect a relevant group.
- Correct answer already selected: close the list and verify; do not clear it.
- Text did not stick: use another supported entry method, then reread the accepted value.
- Date looks entered but is rejected: use the calendar and check the resulting date and error state.
- Resume missing at review: return to its upload page, attach the selected file and recheck the application before stopping at review again.

Allow up to three distinct supported recovery strategies for a field by default. A strategy that is clearly unsafe or inapplicable is not tried just to exhaust the limit. Do not keep clicking Next on an unchanged page: inspect the errors and repair the fields first.

Keep a configurable overall action/time/spend limit. Reaching a limit pauses with a clear reason; it does not mean completion. Restarting the backend must not erase attempts and restart an endless loop.

## 8. Preserve answers and never invent personal facts

Once the user supplies an answer, save it at the correct customer, employer or job scope. Track whether it is saved, applied and verified.

If selection fails, show **“Answer saved; the bot could not apply it”** and the actual control problem. Do not ask the same question again on every capture. Ask again only when the answer conflicts with current facts, the meaning changes, or the saved choice genuinely does not fit the newly available options.

The model may draft grounded descriptions from the resume and confirmed experience. Mark these for final review; do not silently make them confirmed profile facts.

Never infer citizenship, work authorization, sponsorship, previous employment, demographics, disability, veteran status or consent from appearance, names, job titles or absence of evidence. Existing explicit answers may be matched to clearly equivalent wording. Added qualifiers require supporting saved facts; ambiguous matches need help.

Passwords and verification codes are handled by the authorized browser actions. They are not included in the model's task briefing, decision explanations or public logs.

## 9. Authentication stays within the same goal

Reuse saved employer accounts and sessions. Keep permanent creation/verification history across jobs and restarts. A generic wrong-password message does not establish that an account is absent.

Use the correct customer account for supported Google sign-in. Pause for an unfamiliar account, expanded permissions, CAPTCHA or other security checks needing participation.

For employer email verification, use a separate Gmail tab in the same customer browser, confirm the mailbox identity and inspect only messages relevant to this employer verification. Return to the selected application afterward. Do not change, send or delete unrelated email.

## 10. Keep decisions and live screenshots coordinated

Continue capturing approximately every ten seconds while monitored, including while paused. Replace the visible image on each successful capture and label failures or stale images clearly.

Also observe immediately after an action finishes or the user saves an answer. Do not wait ten seconds between every routine click.

A slow model response must not freeze capture. Only one browser action runs at a time. If the page, customer facts, selected resume or human answers changed while the model was responding, reject the outdated proposal and observe again. Do not build a queue of old actions from successive screenshots.

Stop cancels pending decisions and prevents further actions. After restart, inspect the live page and saved history before continuing; never replay the previous action blindly.

## 11. Make the portal understandable

Show one consistent activity state and explanation:

- **Working automatically:** current operation, intended result and last verified success.
- **Recovering automatically:** what failed and which different strategy is being attempted.
- **Waiting for your answer:** the exact missing or conflicting question and suitable choices.
- **Paused for repair or security:** the known answer, failed operation and useful recovery choices.
- **Ready for final review:** application identity, resume used, completed pages, drafts and concerns.
- **Stopped:** no more automatic actions.

The top status, question box and action options must all describe the same current page. Do not show a missing-answer form for a browser-control failure or an old “action started” message as current progress.

Provide an optional action history showing the short observation, proposed action, result and verification. Do not expose passwords, codes or unnecessary personal data in that history.

## 12. The final-review boundary

Recognize final review from the actual page, not from a prediction or an empty screenshot. Check the correct customer/job, selected resume, accessible review answers and reported errors. Report anything that could not be verified.

Stop all filling and navigation at a verified final-review page. Never click Submit, including to discover errors. If a button's effect might submit, pause rather than guessing.

A missing resume or known incorrect answer is a repair task, not a successful finish. Any bounded repair returns to review for the admin. The admin alone submits.

## 13. First release and model choice

First demonstrate the decision loop on available Workday applications, including FICO and another employer variation, using authorized customer data. Do not claim universal support from one successful application.

Compare the existing image model with at least one stronger model using identical captured cases and controlled browser tasks. Measure verified outcomes, wrong actions, unnecessary questions, time and actual reported cost. Report unavailable cost data honestly.

Present the model comparison and any new paid provider connection for review before normal rollout. This spec does not select a provider or promise that a more expensive model fixes browser-control bugs.

## What approval covers

Approval would authorize staged implementation and testing of this decision layer with existing application automation. It would not authorize automatic submission, guessed personal facts, bypassing security checks, unlimited retries or an unreviewed paid-provider rollout.
