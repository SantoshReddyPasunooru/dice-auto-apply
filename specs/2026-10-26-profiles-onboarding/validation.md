# Validation — Profiles onboarding (Phase 0)

Merge when an admin with no coding background can do all of this in the dashboard, with no terminal.

## Checklist

1. Log in as admin. Sidebar shows the **admin** login, not a customer pretending to be the admin.
2. Open **Profiles**. This is the high-level list: search, compact rows, customer count. The admin’s own email is **not** in the list. No Dice run button, no company job list, no full passport form on this page.
3. Add **two customers** (different names and emails). Both appear as rows with plain names, not IDs. Each row has **Edit** and **Delete**.
4. **Edit** customer A. Low-level screen only. Email is editable. Change A’s email, save. The list and the URL show the new email. Fill passport until **Apply passport 20/20** and “Required answers are ready.” Set a default resume. Upload an EAD card (or visa / driver license). The file appears with its type. Save. Message is ordinary English (“Profile saved”).
5. Back to all customers. Open customer B. Leave one required field empty. Badge shows **Apply passport 19/20** (or similar) and **Finish Profile** plus the missing field in words (for example “expected salary”), not `expected_salary`.
6. Open A, then B, then A. Customer A still has 20/20 and resume. Customer B still shows the missing field. Values do not swap.
7. **Delete** customer B from the list. Confirm says `Remove …? This cannot be undone.` Cancel leaves B in the list. Confirm removes B. Customer A is still there with 20/20. The admin account is still not in the list and has no Delete.
8. From Company apply **Complete profile** for a saved job, the one-customer screen shows a compact **This job** card and only the missing questions for that posting. **Fill with AI** and **Save** sit at the top of that card. Fill writes experience and acknowledgement answers from this customer’s resume and saved details. Save stores them for later similar questions. **ATS score** (technical keywords) and **Optimize resume** show on that card when this customer has a resume. A **Job description** box is filled with the grabbed JD; helper sits under the box. After a Desktop file exists, **Open new resume** opens it. Optimize working / saved / error stays on that card. **Back to this job** returns to Pick customers. Open the same customer from **All customers** with no job in the link: no This job card, no Fill with AI, no ATS, no Optimize, no Job description box, no Open new resume, usual Apply Passport form, values still saved.
9. Dice / Company placeholders name the selected **customer**. Start buttons stay disabled. Start a legacy Record apply using customer A (not the admin). Auto-fill is allowed when passport is ready.
10. Do not click Submit on a live application. Do not run Dice apply to pass this phase.

## Automated

Existing backend passport tests stay green. New tests: `listCustomers` hides admin emails; admin cannot create/target themselves as a customer; admin can delete a customer; deleting a customer does not mix leftover customers; admin/non-admin cannot delete the admin account; admin can change a customer email without mixing leftover customers; extra documents stay with that customer; extra job answers save on that customer and do not mix leftover customers.

## Not done if

- Admin must use the terminal, `.env`, or `profiles.json` by hand
- Admin appears in the customer list or can apply as themselves
- Admin cannot delete a customer, or deleting one mixes leftover customers
- Admin cannot change a customer’s email, or changing it mixes leftover customers
- Extra documents (visa, EAD, driver license) cannot be stored on the customer
- Complete profile from a job does not show this posting’s missing questions
- Extra job answers are not saved on the customer, so the admin must type them again for the next job
- Two customers mix answers after a switch
- Opening 20+ customers still stacks every full form on one page
- Incomplete passport still auto-fills a company form
- This branch ships Dice apply or company mass apply
