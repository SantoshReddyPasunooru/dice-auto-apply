# Employer account workflow — for your review

**Proposed plan. Review this first; implementation will follow in small steps.**

## What this workflow will finish

Open the selected job in the right customer’s Chrome, create an employer account only when needed, verify it through the customer’s Gmail, and sign in successfully.

**It stops before filling or submitting the job application.** Those will have their own next stage.

## Step 1 — Select the job and customer

You select a saved job and one or more customers in Company apply.

Before opening Chrome, the project checks each customer separately:

- Is the dedicated customer Chrome set up and verified?
- Is there a saved password for this employer, or a default password for creating a new account?
- Is another task already using this customer’s Chrome?

If something is missing, the affected customer’s row shows exactly what to fix and links to the right place. Other customers’ readiness is shown separately.

**You see:** Ready to open, Chrome setup needed, Password needed, or Another task is running.

## Step 2 — Open the correct job in customer Chrome

Open the exact selected job in that customer’s dedicated Chrome profile. Reuse the same profile on later visits. Never copy your personal Chrome profile or substitute another customer’s browser.

Check that the opened page is the intended employer and job. If the website redirects to an unavailable job or unrelated page, stop and explain it.

Keep the job tab available throughout the process. Gmail and any Google checks use separate tabs in the same customer browser.

**You see:** Opening customer Chrome → Selected job opened.

## Step 3 — Check what we already know about this employer account

Keep a permanent account record for each customer and employer, shared across that employer’s job links.

Show one of these account conditions:

| What we know | What happens next |
| --- | --- |
| Customer is already signed in | Check the account identity; skip password entry if correct. |
| Employer account is saved | Go to Sign in using that employer’s saved email and password. |
| Account was created but needs verification | Open Gmail and complete verification; do not create another account. |
| Account creation was attempted but the result is uncertain | Inspect the employer page and Gmail; do not attempt another creation automatically. |
| No employer account is known | Try the new-account route once, using the customer’s saved default password. |

A backend restart must not erase this record. Changing the customer’s default password must not change existing employer account passwords.

An account we have no record of may still exist. If the website says it exists, switch to Sign in and save that fact. Do not treat a failed sign-in as proof that a new account is needed.

**You see:** Existing account found, Verification pending, Checking previous attempt, or New employer account needed.

## Step 4 — Open the employer account screen

Click the employer’s Sign in button. If the site requires Apply first, click Apply to reach its account screen.

Wait for the account screen to finish loading. Do not require you to click Continue after a normal page change.

If the customer is already signed in as someone else, stop with a clear identity mismatch. Do not change or reuse that other account automatically.

**You see:** Opening employer sign-in.

## Step 5A — Existing account: fill and sign in

Use this employer’s saved email and password. If no employer password is known, try the customer’s default password once, clearly treating it as an attempt rather than a confirmed employer password.

Fill the email and password, then click Sign in once. Wait and inspect the result.

- Successful sign-in: continue to Step 8.
- Verification required: continue to Step 6.
- Wrong password or locked account: stop automatic password attempts and show what needs fixing.
- Unclear result: inspect again for a limited time; do not repeatedly press Sign in.

**You see:** Signing in → Signed in, Verification needed, or Password/account problem.

## Step 5B — New account: create it once

This route is allowed only if there is no saved account or earlier account-creation attempt for this customer and employer.

1. Open Create Account.
2. Fill the customer email.
3. Fill the saved default password and its confirmation.
4. Check the account-accuracy confirmation you have authorized us to accept.
5. If there are different terms, subscriptions or additional agreements, show them for your review rather than accepting everything automatically.
6. Save the employer credentials and record that account creation is being attempted **before** clicking Create Account.
7. Click Create Account once.
8. Inspect the result.

If creation succeeds, record that fact immediately. If verification is needed, record Verification pending and go to Step 6.

If the email already has an account, record Existing account and use Step 5A. If password requirements fail, show them so you can choose a valid password. If the outcome is uncertain, preserve the attempt record and investigate; never automatically start sign-up again.

**You see:** Creating employer account → Account created / Verification pending / Existing account / Needs your attention.

## Step 6 — Open customer Gmail and find the verification email

Open Gmail in a separate tab in the same customer Chrome profile.

1. Confirm the mailbox belongs to the selected customer.
2. Search for account-verification messages for this employer and customer.
3. Allow a short wait for email delivery and check again automatically.
4. Check the sender, recipient, employer, message purpose and timing before using it.
5. Prefer the latest valid message for this account; do not open unrelated email links.

For a new creation, look for messages received around that attempt. For an older pending account, use its saved creation/verification history rather than assuming the account was created in the current run.

If no email arrives, the bot may request **Resend Account Verification once** on the employer website, then check Gmail again. Save that resend attempt so restarting the backend does not repeatedly send emails.

If Gmail is signed out or shows another customer’s mailbox, show the problem and wait for the correct Gmail sign-in. No employer password is entered into Google.

**You see:** Opening customer Gmail → Waiting for employer email → Verification email found, or a specific Gmail/email problem.

## Step 7 — Verify the account and return to sign-in

For a verification link:

- Open only the matching employer’s account-activation link in the same customer browser.
- Check for a successful activation message.
- If the link is expired or already used, inspect the result before deciding whether another email is needed.

For a verification code:

- Read the code from the matching message.
- Enter it only into the employer’s matching verification form.
- Do not show the code in activity messages or save it as a reusable password.

Record the account as verified only when the website provides confirmation. A clicked email link alone does not prove verification succeeded.

Then return to the employer’s Sign in page. Fill the saved employer email and password and click Sign in once. Do not return to Create Account.

If activation signed the customer in automatically, skip unnecessary password entry and check that signed-in account instead.

**You see:** Verifying employer account → Account verified → Signing in.

## Step 8 — Confirm successful sign-in

Check that the employer website shows a signed-in account belonging to the customer.

A visible Sign out button alone is insufficient. Use the displayed email or the employer’s account/profile area to check identity.

If the email cannot be checked, show **Signed in, but customer identity could not be verified**. Do not silently call it complete. Ask for human review only for this unresolved case, not after every normal transition.

If the website shows an error, verification request or password screen, the task is not complete.

Save the successful employer sign-in in the permanent account record.

**You see:** Employer sign-in verified for [customer email].

## Step 9 — Return to the selected job and stop

Return to the original job if sign-in moved away from it. Confirm the intended job is still available and the customer remains signed in.

Leave Chrome open for your review. Do not enter work history, education, application answers, or click Submit.

**You see:** Stage 1 complete — signed in and ready at the selected job.

## What the screen should show throughout

A separate row for each customer with:

- Customer name and email, employer and job.
- Current workflow step and account condition.
- Time elapsed and last confirmed progress.
- A specific explanation when something needs attention.
- Open Chrome, Stop this task and Stop all tasks.

Normal steps move forward automatically. If the bot is waiting for something you must do, it watches for completion for a limited time; no routine Continue button is needed.

If waiting expires, it clearly marks the task as needing attention. After the issue is fixed, a new Start checks the saved account record and current website state instead of starting everything from scratch.

Stop must end further typing/clicking and close only the task’s automation windows. It preserves the customer’s Chrome profile, employer password and account history. Refreshing the project or restarting the backend must not lose these records or leave a customer blocked forever by an old running task.

## What we need to fix or add

The current code contains parts of this flow, but it is not yet a complete, verified workflow. In particular, we must check or complete:

- Clear progress for each named step.
- Consistent use of saved employer-account state on every route.
- The “account already exists” route.
- Returning to sign-in automatically after account creation or activation.
- Finding the correct verification email reliably, including older pending accounts.
- One-time resend handling and verification-code support.
- Checking activation success and signed-in customer identity.
- Returning to the original job before marking the stage complete.
- Recovery after refresh, Stop, worker failure and backend restart.

## Order of implementation and review

### Part A — Account memory and decision-making

Make the permanent customer/employer record reliable. Confirm a different job and a backend restart never trigger another account creation. Handle existing accounts and uncertain past attempts.

**Review:** show the saved account condition and the next chosen action for the customer.

### Part B — Open job and existing-account sign-in

Open the right customer Chrome and job. Navigate to sign-in, enter saved credentials once and report the actual result.

**Review:** successful sign-in and wrong-password examples, without any application filling.

### Part C — One-time account creation

Create a new employer account once, record the outcome, and switch to sign-in or verification as appropriate.

**Review:** new-account and “account already exists” examples; no duplicate creation after restarting.

### Part D — Gmail verification

First implement and test matching activation links. Then add one-time resend and code-based verification. Return automatically to employer sign-in.

**Review:** real authorized verification flow, missing email, expired link, wrong mailbox and ambiguous messages.

### Part E — Completion and interruption handling

Check customer identity, return to the selected job, and stop. Verify Stop, page refresh, backend restart and automatic recovery without duplicate account creation or repeated password attempts.

**Review:** the complete Stage 1 flow on one employer and two customers, plus another job from that same employer.

## Acceptance examples

We should demonstrate all of these before calling Stage 1 ready:

1. New customer/employer account: create → Gmail verification → sign in → original job.
2. Existing verified account: sign in → original job, with no sign-up attempt.
3. Existing unverified account: Gmail verification → sign in, with no sign-up attempt.
4. Another job at the same employer: reuse the same account and credentials.
5. Backend restart after account creation: continue verification/sign-in, never create again.
6. Wrong password: one attempt and a clear error, not repeated failures.
7. Missing or expired verification email: bounded wait/resend and an honest result.
8. Wrong customer browser or mailbox: stop without using another person’s account.
9. Stop during the flow: no further browser actions; saved account history remains.
10. Every successful case ends at the selected job without filling or submitting the application.
