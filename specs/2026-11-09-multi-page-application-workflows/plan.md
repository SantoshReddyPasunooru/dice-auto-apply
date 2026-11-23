# How we will build this, step by step

**Proposed plan for your review. We have not started building this feature.**

We finish and demonstrate each step before moving to the next. You review the result along the way.

## Step 1 — Check what already works

Go through the current application tools and choose one Workday employer as our first example. List the pages, sign-in requirements and known problems. Use test information and stop before submission.

**You should see:** a clear example of the application we will support first and a list of what still needs fixing.

## Step 2 — Make opening, sign-in and stopping reliable

Let you open the right customer Chrome window from the project. Check the employer’s sign-in separately. Add clear messages for security checks, a way to continue after signing in, and reliable Stop and Stop all controls.

Also fix old runs that incorrectly remain marked active after a restart.

**You should see:** a customer can open Chrome, sign in, pause, continue and stop without affecting another customer. No job answers are filled at this stage.

## Step 3 — Organize the customer’s information

Let you save and review each previous job and school separately. Keep dates and descriptions attached to the correct record. Make sure corrected answers replace older answers on future attempts.

**You should see:** the customer’s information is complete and understandable before the bot starts typing it into a website.

## Step 4 — Fill one page correctly

Make the bot complete one application page and check that every answer stayed correct. Test dropdowns, repeated fields, questions that appear later, and website errors.

The bot must ask for help when it is unsure. It must not press Submit to find missing answers.

**You should see:** one page filled accurately, with any unresolved questions clearly explained.

## Step 5 — Move through the whole application

Add the remaining pages. After each page, check the answers, click Next and confirm the new page opened.

Test interruptions and continuing later. Make sure completed jobs and schools are not added twice.

**You should see:** the bot reaches final review without submitting, and can continue after an interruption.

## Step 6 — Reuse a learned route

Let you teach an unfamiliar navigation step when necessary. Try the same learned route with another customer and another compatible job.

Personal answers must come from the new customer, not the recording. If the website is different, the bot asks for help.

**You should see:** useful time saved without manually recording every application.

## Step 7 — Final review and application history

Show the customer, job, resume and unresolved issues before you submit. After you submit manually, check for confirmation and update application history.

If the outcome is uncertain, show that clearly and avoid duplicate submission.

**You should see:** an accurate distinction between ready for review, submitted and needs confirmation.

## Step 8 — Expand carefully

After the first employer works, try a second employer. Then test two customers in separate windows. Support more websites only after these checks pass.

Keep customer information and previous progress when fixing problems. If a new change causes trouble, return to the last working behavior without deleting saved customer information.

## First sub-spec for review

Start with [Stage 1 — Open the job and sign in as the customer](../2026-11-09-workflow-stage-1-customer-signin/requirements.md). It breaks the opening and sign-in work into steps 1A–1E, including the password section on Profiles. Account creation is included in this proposed stage, with human review of terms and security checks; application filling and submission are excluded.
