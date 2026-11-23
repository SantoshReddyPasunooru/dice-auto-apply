# Stage 1 — Open the job and sign in as the customer

**Draft for review. This document does not change the app yet.**

## Goal

Before working on application pages, make sure the project can open a selected job in the right customer's dedicated Chrome window and help that customer sign in or create an employer account.

This stage ends when the employer website shows the customer is signed in. The bot does not fill the application or submit it.

## 1. Add a password section to the customer profile

Add a section called **Application website sign-in** containing:

- **Customer email:** the saved customer email, shown clearly.
- **Password for new employer accounts:** the password you provide for the bot to use when signing up with that email.
- **Save password:** saves it for that customer.
- A hidden password display by default, with Show / Hide and Replace controls.
- A clear saved/not-saved message. Leaving the password box blank while saving other profile information must not erase a saved password.

Explain beside the field: “Used to create employer application accounts. This is not your Google or Gmail password. An existing employer account may use a different password.”

Only an admin can enter, replace or reveal this password. Store it securely; do not put it in activity messages, recordings or error reports. Ordinary customer lists must not return passwords.

Keep the existing employer Credentials controls. If an employer account already has its own saved password, use that employer-specific password first. The new profile password is the default for creating new accounts; it must not overwrite existing employer passwords.

## 2. Open the selected job in the right Chrome profile

From Company apply, choose a job and a customer, then click **Open job and sign in**.

The project opens that exact job in the customer's dedicated Chrome profile. It must not use your personal Chrome profile, another customer's profile or an anonymous replacement.

If customer Chrome setup has not been completed, offer **Set up customer Chrome** and continue with the job after setup succeeds. Keep the customer's saved profile for later visits.

If that customer already has a browser task running, show it and offer Open Chrome or Stop. Do not open competing tasks for the same customer.

For the first test, handle one customer and one Workday employer. Support additional employers only after this example works.

## 3. Find the employer's sign-in page

On the job website, the bot looks for **Sign in** or the equivalent account button and clicks it.

If the website first requires **Apply** to reach sign-in, the bot may click Apply. It must keep the selected job so it can return to that job after signing in.

If the customer is already signed in, skip entering credentials and check that the account belongs to the customer.

If the account identity cannot be checked, ask you to confirm it. Do not call it a verified customer sign-in just because a page opened.

## 4. Sign in when an employer account already exists

Use the customer email and that employer's saved password.

If there is no employer-specific password, the bot may try the password you saved on the customer profile once. A failed attempt must pause rather than repeatedly trying passwords.

If the password is wrong, show **[Customer] — sign-in failed at [Employer]. Update the employer password or finish sign-in in Chrome.**

Do not automatically reset a password, change an existing account or create duplicate accounts.

## 5. Sign up when the customer has no employer account

Click **Create account / Sign up** when the site clearly offers that route and an account needs to be created.

Fill:

- The customer email.
- The saved password for new employer accounts.
- Confirm password, if requested.

If the site requires a stronger password, show the requirement and let you replace the saved password. Do not silently invent a different password.

If terms or account consent must be accepted, pause and let you review and accept them in Chrome. Then you click **Continue** in the project.

When required fields and human checks are complete, the bot may click **Create account**. Starting this action means you intend to create an employer account for this customer. This is separate from submitting a job application.

After account creation succeeds, remember the password for that customer at that employer. Changing the profile's default password later must not change the password stored for an already-created account.

If the website says the email already has an account, switch to sign-in or ask for the correct employer password. Do not keep attempting sign-up.

## 6. Pause for verification and unfamiliar screens

If an email link, security code, CAPTCHA or another human check appears, show **Action needed for [Customer] at [Employer]**, with Open Chrome and Continue buttons.

You or the customer completes that step in Chrome. The bot checks the result when you continue.

This stage does not read email automatically, bypass security checks or keep retrying blocked access. If it cannot recognize the page, it asks for help instead of clicking blindly.

## 7. Show clear progress and stop controls

Show these activities as they happen:

- Opening [customer]'s Chrome.
- Opening the selected job.
- Opening employer sign-in.
- Signing in / Creating employer account.
- Waiting for your action.
- Signed in — stage 1 complete.
- Could not complete sign-in — with the reason and next action.

Show elapsed time and the last confirmed activity. If the information is out of date, say so.

Always offer Open Chrome and Stop. Keep Stop all available for old and current application tasks. Stopping must end further typing/clicking and close only the owned automation window while keeping the saved profile and credentials.

## When this stage is complete

The selected job has opened in the correct customer Chrome profile, employer sign-in has succeeded, and the signed-in customer has been verified or explicitly confirmed by you.

Leave Chrome open at the selected job or application entry page. Show **Signed in — ready for the next stage**. Do not start filling application questions.

## Not included yet

- Filling work history, education or application questions.
- Moving through the full application.
- Submitting an application.
- Automatic email verification or password resets.
- Supporting every Workday employer immediately.
- Signing in to Google using the new employer-account password.

## Decision proposed for your review

The profile password is a default for new employer accounts. Existing employer-specific passwords take priority. This avoids breaking accounts that already use different passwords.
