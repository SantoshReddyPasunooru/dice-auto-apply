# Validation — Company apply, pick customers (Phase 1, second spec)

Merge when an admin with no coding background can do this in the dashboard, with no terminal.

## Checklist

1. Log in as admin. Open **Company apply**. Select a saved job. **Pick customers**. The next screen shows **this job** (name or link), not a database id. **Back to saved jobs** is easy to see and returns to the Saved jobs list.
2. First time on that job: Chrome opens **this posting**, the screen says **Checking this job**, questions are stored, Chrome **closes**. That same read also captures the job description for Optimize resume (their table, not this list). No field is filled. Submit is not clicked. Only one Chrome window, not one per customer.
3. Come back to Pick customers for the **same** job. Chrome does not open again. The customer list is still there.
4. The customer list is searchable and compact, with a count. The admin account is not in the list.
5. Only customers who can answer this job’s required fillable questions have a checkbox. A customer missing a required value (resume, a passport field this form asks, or an unmatched required question such as a hybrid yes/no) has **no** checkbox and **Complete profile**. An **Eligible** row still shows **Optimize resume** (opens This job). A leftover essay does not block eligibility. Optional EEO does not block.
6. Open **Complete profile**. The customer screen shows a **This job** card with **this posting’s missing questions** (plain labels from the form, not database keys). Fill them, **Save**. **Back to this job** returns to Pick customers. They are now eligible. Chrome does not reopen. That saved profile / those saved answers are reused on a later job unless that later job asks something still missing. From an Eligible row, **Optimize resume** opens that same This job card (ATS + Optimize) even though there are no missing questions.
7. Opening the same customer from **All customers** (no job in the link) still shows the usual Apply Passport form. It does not invent a This job card.
8. Check two eligible customers. Leave for Profiles, then return to Pick customers for the same job. Both checks are still on.
9. Select a **different** saved job and pick customers. Chrome may open once for that new posting. The previous job’s checks do not appear. Eligibility can differ.
10. **Start apply** is enabled when at least one eligible customer is checked. Label says "Start apply for N customer(s)". Clicking it navigates to Company apply home where Today's runs appears. No auto-Submit. No Dice.
11. With no job selected, the picker does not run. The admin sees “Pick a job first” and can use **Back to saved jobs**.

## Automated

Existing job-link and profile tests stay green. New tests: stored questions are reused without a second open; eligibility is computed from **this job’s questions** vs the saved profile and saved answers (not a generic 20/20-only flag); missing required fillable values cannot be picked; leftover human-only questions do not block; optional EEO does not block; unmatched required questions do block until a saved answer exists; completing and saving this job’s missing values can make them eligible on re-compare; a second job does not inherit the first job’s picks; Chrome read does not fill or submit; gaps for this job + this customer list the missing labels.

## Not done if

- Admin must use the terminal or edit JSON to remember who was picked
- The admin account can be checked as a customer
- Ineligible customers can be checked
- Eligible customers have a checkbox but no **Optimize resume** path to This job
- Eligibility ignores this job’s form and only looks at a generic passport stamp
- Complete profile opens the generic form and does **not** show this job’s missing questions
- Saving this job’s missing answers does not make the customer eligible on return
- Chrome stays open, fills the form, or clicks Submit
- One Chrome window opens per customer
- Completing a profile is not saved, so the admin must fill it again for the next job
- **Back to saved jobs** is missing or hard to find
- Checking a customer starts apply
- This slice ships parallel apply, human Submit, close/record, or Dice
