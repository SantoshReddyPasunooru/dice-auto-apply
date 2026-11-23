# Stage 1 — Small steps to build and review

**Draft only. We will build this after you review the scope.**

## 1A. Save the customer's application password

Add the Application website sign-in section to Profiles. Allow an admin to save, hide, show and replace the default password for new employer accounts. Preserve existing employer-specific passwords.

**Review result:** you can save a password for one customer without affecting another customer or losing it when saving other profile details.

## 1B. Open the job in customer Chrome

Add Open job and sign in to Company apply. Open the selected job using that customer's dedicated persistent Chrome profile. Offer integrated setup if it is missing. Add clear progress, Open Chrome and Stop controls.

**Review result:** the right job opens in the right customer window, with no application filling.

## 1C. Reach employer sign-in

For one Workday employer, recognize whether the customer is signed in, needs sign-in or needs an account. Click the appropriate Sign in or Apply button and keep the selected job available.

**Review result:** the bot reaches the correct account screen and clearly explains what it will do next.

## 1D. Fill sign-in or sign-up

First check in the database, whether the account is already created i.e signed up, if yes then sign-in, if not then create the account and try to sign-in, it asks for gmail verification then check for the gmail in the seperate tab to verify it and once its verified, then come back and sign-in

**Review result:** both an existing-account example and a new-account example can be completed without repeated failed attempts or mixed customer details.

## 1E. Confirm and stop at the stage boundary

Check the signed-in account, return to the selected job if needed, and show Stage 1 complete. Keep the browser open for review. Test Stop, refreshing the project and continuing after a human check.

**Review result:** the customer is signed in, no application answers were filled, and nothing was submitted.

Only after these steps work should we begin the next sub-spec: completing and verifying the first application page.

## Consolidated workflow for review

Read [Employer account workflow — step by step](workflow-for-review.md) first. It brings the full intended flow and the remaining gaps together, with Parts A–E for implementation and review. It supersedes earlier instructions to use Continue after each action; routine transitions should be automatic. Account-accuracy confirmation is authorized, while other agreements still need review.