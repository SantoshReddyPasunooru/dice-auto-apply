# Applications with several pages — proposed behavior

**For your review. Nothing described here has been built yet.**

## What we want

You choose a job and the customers who should apply. The bot opens each customer’s own Chrome window, helps complete the application one page at a time, and stops for your final review.

You should not have to type a full application for every customer to teach the bot. It should use the customer information you already saved.

We will start with Workday at one employer. After that works reliably, we can support more employers and other application websites.

## 1. Prepare the customer once

On the customer’s profile, you can save:

- Contact details and other personal information.
- Each previous job, including employer, title, dates and description.
- Each school, including degree, subject and dates.
- Resume and answers the customer has confirmed.

Information taken from a resume must be reviewed before the bot treats it as correct. The bot must keep separate jobs and schools separate, even when the form repeats the same field names.

If the customer has no Chrome profile, click **Set up customer Chrome**. A dedicated Chrome window opens for that customer to sign in. After sign-in is checked, the project remembers this window’s profile for later applications.

This setup is available both on the customer profile and beside the customer in Company apply.

## 2. Choose a job and customers

Company apply shows whether each customer has:

- Enough saved information to start.
- A ready Chrome profile.
- A sign-in that needs attention on the employer’s website.

Some questions appear only on later pages. “Ready to start” does not mean the bot already knows every answer. If a new question needs your help, it pauses there.

If a customer already has an application running, another application for that customer waits its turn. Different customers can work in separate windows. We propose starting with no more than two customers at once.

## 3. Sign in to the employer’s website

Being signed in to Google does not mean the customer is signed in to Workday. An employer may require its own account.

The bot first checks whether the customer is already signed in to that employer’s application website.

If not, the screen says **Sign-in needed for [customer] at [employer]**. You can open the customer’s Chrome window, complete sign-in, and click **Continue after sign-in**.

The bot also pauses for account creation, verification emails, security codes or “prove you are human” checks. It does not keep retrying or try to get around those checks. Passwords are entered in Chrome, not recorded as part of the bot’s instructions.

## 4. Complete one page at a time

For each page, the bot:

1. Reads the questions currently shown.
2. Fills answers from the correct customer’s saved information.
3. Checks that the form actually kept those answers.
4. Looks for wrong answers, missing answers and website error messages.
5. Handles any new questions that appeared because of an earlier answer.
6. Clicks **Next** only when the page is ready.
7. Checks that the next page really opened before continuing.

It must not assume every application has exactly five pages or the same page order.

Uploading a resume is only a starting point. The bot still checks whether the website put the right employers, schools and dates into the form.

## 5. Use the right answer

An answer you have explicitly reviewed for this application comes first. Otherwise, the bot uses a confirmed customer answer or the customer’s saved details.

If two saved answers disagree, it shows the disagreement instead of silently choosing one.

The bot must:

- Keep “No” separate from “Not specified.”
- Keep an unchecked box separate from a missing answer.
- Choose a matching dropdown option, not simply the first available option.
- Use the correct dates for each job and school.
- Avoid guessing work authorization, sponsorship, citizenship, demographics, qualifications or experience.
- Show proposed AI answers for review before treating them as confirmed facts.

When you correct an answer, the correction should be used on the next attempt. The bot must not keep bringing back an older answer.

## 6. Ask for help when needed

If something cannot be completed confidently, show:

- Which customer and job need attention.
- Which page and question are affected.
- What the bot tried to enter and what the website shows, when available.
- What you should do next.

Example: **Yagnesh — Education: the saved degree is not available in this dropdown. Please choose the correct option, then click Continue.**

The bot can retry a temporary problem a small number of times. If the same attempt keeps failing, it pauses. Repeating the same unsuccessful action is not progress.

A page that failed to load must never be called complete just because the bot could not see any missing fields.

## 7. Show clear progress

Each customer’s row shows the current activity, how long the run has taken, the last confirmed progress, and anything needing your attention.

Examples:

- Opening customer Chrome.
- Waiting for employer sign-in.
- Experience — checking 3 previous jobs.
- Application questions — 2 answers need review.
- Ready for final review.

Show a page count only when the website provides a reliable count. If the project cannot get a fresh update, clearly say the displayed information may be out of date.

## 8. Stop and continue later

You can stop one application or click **Stop all application runs**.

Stopping closes only the bot’s application windows and stops further typing or clicking. It leaves your regular Chrome windows alone and keeps the customer’s saved sign-in information.

The Stop all button stays available after refreshing the page and includes older runs. If a window cannot be closed, the project says so rather than claiming everything stopped.

When continuing an interrupted application, the bot checks what is actually open and carries on from the right place. It should not repeat completed pages, add duplicate jobs or schools, or leave a customer permanently blocked by an old “running” message.

## 9. Reuse what the bot learns

A recording teaches the bot where to go and how to recognize a page. It must not store a customer’s personal answers as instructions for everyone else.

You should only need to teach an unfamiliar part of a website when necessary. You should not need to record every application from start to finish.

If another employer’s application looks different, the bot checks the differences. It asks for help if it cannot safely reuse what it learned.

Changing a shared recording should not unexpectedly change an application already in progress.

## 10. Review and submit

The bot stops at the final review page. **You review the application and click Submit in Chrome.**

The bot must never click Submit just to test for missing answers.

An application is marked submitted only when there is evidence, such as a success message, receipt number or matching entry in the customer’s application history.

Closing Chrome does not mean the application was submitted. If submission is uncertain, the project asks you to check rather than trying to submit again. You can also explicitly mark it submitted with a note; the project distinguishes your confirmation from confirmation it observed itself.

## What we are not promising

- Every Workday employer will work immediately.
- Chrome and websites will never produce errors.
- The bot will bypass security checks.
- The bot will create accounts, accept terms or submit applications on its own.
- AI will invent missing personal facts.

## Decisions for your review

The proposed starting point is:

- Workday at one employer first.
- One customer first, then two customers at once.
- Customer reviews new factual answers before the bot continues.
- Separate checks for customer Chrome sign-in and employer sign-in.
- You keep control of final submission.
