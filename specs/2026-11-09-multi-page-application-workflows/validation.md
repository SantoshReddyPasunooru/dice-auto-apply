# How you will know it works

**Review checklist. These are checks we still need to carry out, not claims that the feature is finished.**

## Customer setup and sign-in

- A new customer can set up Chrome from the project without manually creating a Chrome profile first.
- The same customer profile is reused on later applications.
- Signing in as the wrong person prevents filling.
- Workday sign-in is checked separately from Google sign-in.
- A verification code or security check pauses the bot and tells you what to do.
- Two customers never receive each other’s answers or browser sessions.

## Correct answers

- A correction you save appears on the next attempt instead of the old answer.
- Two previous jobs keep their own employer names, titles and dates.
- Two schools keep their own degrees and dates.
- “No,” “Not specified,” an unchecked box and an unanswered question are treated differently.
- The bot chooses the right field when names are similar.
- A dropdown without the right option asks for help instead of picking something else.
- Mistakes introduced by resume autofill are found before continuing.
- A question revealed by an earlier answer is not missed.
- Missing personal facts are not invented.
- A nonempty wrong answer is corrected or flagged, not called complete.

## Moving through pages

- The bot completes the first employer’s application up to final review.
- It checks that Next actually opened a new page.
- It handles an extra or differently ordered page, or clearly asks for help.
- A failed page load does not become Ready for review.
- An unfamiliar page does not cause random clicking.
- No check for missing fields accidentally submits the application.

## Stopping and continuing

- Stop ends typing and clicking for that application and closes its bot window.
- Stop all includes older runs and remains available after a page refresh.
- Your normal Chrome windows remain open.
- Saved customer sign-in information is retained.
- A window that cannot be closed is reported clearly.
- Continuing after an interruption starts in the right place and does not duplicate previous jobs or schools.
- An old “active” message cannot block a customer forever after a restart.

## Clear messages

- You can see the customer, job, current activity and last confirmed progress.
- Every request for help identifies the affected customer and question.
- If progress information is out of date, the screen says so.
- A repeated failure ends with a useful explanation instead of endless retries.

## Reusing a recording

- A learned route works for a second customer without retyping the full application.
- The second customer receives their own answers.
- Passwords and personal answers are not included in the reusable instructions.
- A different application layout triggers a check or asks for help.
- Changing a recording does not unexpectedly change a run already underway.

## Review and submission

- The bot stops before final submission.
- You can inspect the correct customer, job and resume before submitting.
- A confirmed submission is recorded with supporting evidence.
- Closing Chrome alone does not mark the job submitted.
- An uncertain submission is shown as needing confirmation and is not submitted again automatically.

## What we will show you after each step

A short demonstration, the checks that passed, any checks that failed, and the remaining limitations. We will not describe the whole feature as ready based only on tests that do not use an actual application website.
