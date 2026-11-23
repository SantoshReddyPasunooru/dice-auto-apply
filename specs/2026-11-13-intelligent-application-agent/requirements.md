# Intelligent application bot — proposed changes

**Implementation authorized by the user on November 13, 2026. See implementation-status.md for completed work and remaining validation.**

## What we want

After you select a job and customer and click Start, the bot should open the right customer Chrome, sign in, complete every application page from saved customer information, and stop at final review.

You should not need to approve routine typing, selecting, scrolling or Next clicks. The bot asks for help only when it cannot safely resolve something. You review and submit the final application yourself.

Our first target is one CVS Workday application. We must demonstrate it working repeatedly before saying the system supports Workday generally.

## Why we are changing the current bot

The current system can recognize screens and fill many fields, but it sometimes mistakes typed text for a selected answer, fails to use the right kind of control, or stops without diagnosing the failure. Its screenshot observer and browser actions are not yet one reliable decision-making flow.

A more expensive image model alone will not fix those problems. We will improve browser control and answer checking, then compare models on the same difficult examples.

## 1. One owner of the customer browser

Only one part of the bot may change a customer's browser at a time. It owns navigation, typing, clicking, scrolling, uploads and tab changes.

The live screenshot monitor observes the run. It must not click or switch the selected tab behind the bot's back.

Each customer keeps their own dedicated Chrome profile. Different customers never share account sessions or answers. Jobs for the same customer wait their turn.

Stop must stop all further actions for that task, including actions already being prepared. Stop all includes older tasks. Neither action closes unrelated personal Chrome windows or deletes saved customer data.

## 2. Understand the task throughout the run

Before making a decision, the bot has:

- The customer name and verified account identity.
- The employer, selected job and selected resume.
- The current page and its questions.
- The customer's saved facts and confirmed answers.
- What it already tried and what actually happened.
- Missing information, unresolved errors and any AI-drafted answers.
- The instruction to stop at final review and never submit.

It should not repeatedly forget why it opened a tab or retry an action that already failed.

Changing a customer profile during a run must be noticed. Before using the changed facts, the bot refreshes them and checks whether they contradict answers already entered.

## 3. Think, act, check and adjust

For each page or difficult field:

1. Read the full page, including fields below the visible screen.
2. Identify the control: text, dropdown, search list, checkbox, radio choice, date, file upload or repeated record.
3. Find the intended answer in the customer's data.
4. Choose an appropriate way to enter it.
5. Perform one bounded action.
6. Read the result and check it independently.
7. Continue if correct; otherwise diagnose the failure and try a different supported method.

A successful click or typing command is not proof that the field is correct.

When the normal page controls are unclear, the bot can use a screenshot to understand the field and locate the correct control. Screenshots help decide how to act; they do not supply missing personal facts.

## 4. Handle dropdowns and choices properly

For a dropdown, the bot first checks whether the correct value is already selected. If so, leave it selected and close the list.

Otherwise, open the correct field's list and look for the intended option. If it is not visible, search when the control supports search, or scroll inside that list to reveal more choices. Handle grouped choices by inspecting the group before opening it.

The bot must not select the first suggestion just to move forward. Similar wording is accepted only when the meaning is clearly the same, such as United States and United States of America.

After selection, check the accepted selection shown by the website. Typed search text is not enough. Close the list before moving to another field.

For radio choices and checkboxes, select the option under the correct question and read its checked state. Keep No, False, unchecked and unanswered distinct.

If the correct option is unavailable or two choices are ambiguous, pause with the question and choices shown.

## 5. Keep repeated records separate

Each employer, role, school, degree and date range must stay attached to the correct saved customer record.

If the form has two Start Date fields, the bot must identify which job or school each belongs to. It must not fill the same value into both simply because the labels match.

Add or remove repeated records only when needed to match reviewed customer information. Do not duplicate records after an interruption or retry.

## 6. Use confirmed facts and clearly marked drafts

Use current saved customer facts first. Respect explicit, customer-reviewed answers to employer-specific questions. If sources disagree, show the conflict rather than silently choosing.

The bot may draft supported descriptions, summaries and other non-sensitive responses from the customer's resume and saved information. Keep a list of those drafts for final review. Do not turn drafts into confirmed facts without review.

Do not invent employers, dates, qualifications, work authorization, sponsorship, citizenship, demographics, previous employment at this employer, or communication consent.

Optional fields may stay empty when no answer is known. Optional marketing consent must not block the application merely because it has not been accepted. Required declarations without a confirmed answer need human input.

## 7. Ask only useful questions

When help is needed, show in the existing portal panel:

- The customer and job.
- The exact question or problem.
- Whether the problem is missing information, conflicting information, failed selection, authentication or an unfamiliar control.
- What was tried and why it did not pass checking.
- An input or appropriate choices when an answer is needed.

Saving an answer stores it for that customer, at the correct scope. A CVS-specific declaration must not become an answer about every employer. Resume automatically after the answer is saved and verified on the page.

Do not ask the user to re-enter data that is already saved merely because a browser-control strategy failed.

## 8. Sign-in and verification

Always choose Apply Manually. Do not reuse a previous application or select resume-autofill as the entry route.

Reuse employer-specific credentials and the customer's existing session. Keep permanent records of account creation and verification. Changing job links or restarting the backend must not trigger repeated sign-up.

If email verification is required, use a separate Gmail tab in the same customer browser. Confirm the mailbox and matching employer message before following its activation link or entering its code.

Wrong-password messages do not prove that an account is absent. Inspect the saved account state and employer response before choosing recovery. Prevent repeated password attempts, account creation and verification resends.

Google sign-in may be used when offered. Pause for an unfamiliar account, expanded permissions, security checks, CAPTCHA or other actions needing the customer's participation. Never enter an employer password into Google.

## 9. Verify the page before Next

Check that:

- Required fields have accepted values.
- Entered values match the intended customer answers.
- Dropdowns have accepted selections, not only search text.
- Repeated records are correct and not duplicated.
- Uploads are confirmed.
- Newly revealed questions are handled.
- The website is not reporting unresolved validation errors.

Then click the recognized Next or Save and Continue action. Check that the next page really opened before recording progress.

Never click Submit to discover validation errors. Never treat an empty screenshot or unreadable page as a completed form.

## 10. Recovery and continuing later

Remember the last verified page, the chosen answers, unfinished work and previous attempts.

After a restart or browser interruption, inspect the live page before continuing. Do not replay earlier actions blindly.

Retries must be limited and purposeful. Try a different supported strategy when the first fails. If no strategy succeeds, pause with the reason. Do not keep retrying the same password, selection or Next button indefinitely.

If it is unclear whether an account was created or an application was submitted, investigate or ask for help before attempting the action again.

## 11. Keep the live portal useful

Show the current page, activity, last successful action, unresolved questions and whether the bot is acting, waiting or ready for final review.

Keep screenshots updating approximately every 10 seconds while the task is monitored, including when paused. Replace the displayed image when a new one arrives. Slow image analysis must not freeze capture or the portal.

Clearly label stale captures, failed analysis and unsupported screens. Show when the current explanation was generated so old advice cannot be mistaken for advice about a new image.

When the bot asks for a decision, offer only actions confirmed available on the current page. Selecting a recovery action requires approval; ordinary supported filling and navigation remain automatic.

## 12. Final review belongs to you

At the final review page, stop all filling and navigation. Show:

- Customer, employer, job and resume used.
- Completed application pages.
- AI-drafted responses.
- Any unresolved concerns or changes worth checking.

You review, correct and submit in Chrome. The bot never clicks Submit.

Closing a tab is not proof of submission. Any later submission tracking must rely on explicit confirmation or separately identified user confirmation.

## 13. Compare stronger models fairly

Keep the inexpensive screenshot model as a baseline. Compare it with at least one purpose-built browser/computer-use model on the same captured examples and test applications.

Measure correct decisions and verified outcomes, not how convincing a model's explanation sounds. Include dropdowns, hidden options, repeated records, validation errors and verification screens.

Choose based on reliability, response time and measured cost per completed application. Do not pick a model only because it is newer or more expensive. Model selection and any new paid provider connection will be presented for your review before rollout.

## What approval would cover

Approval authorizes staged implementation and testing of this design. It does not authorize automatic job submission, fabricated customer facts, bypassing security checks, unlimited retries, or declaring every employer supported after one successful test.

The release target is a repeatable, accurately filled CVS application through final review. Support for other employers follows separate validation.
