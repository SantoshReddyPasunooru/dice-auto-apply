# Requirements — Profiles onboarding (Phase 0)

## Context

Roadmap Phase 0: customer profiles with 95% prefill. The admin is the operator. Customers hired the admin. Admins are ESL and non-coders.

## In scope

- Admin vs customer: customer list never includes the admin account
- High-level Profiles list: search, compact rows, count, add customer (name + email)
- Admin can **edit** a customer on the one-customer screen (Save), including changing the customer’s email
- Admin can **delete** a customer from the list or the one-customer screen, after a plain-English confirm. Admin cannot delete themselves. Non-admins cannot delete.
- Extra documents on the customer (visa, EAD card, driver license, passport, other): upload PDF or photo, list, remove. Separate from the resume
- Low-level one-customer screen: Apply Passport (20 keys), resume, optional extra documents, optional EEO, extra details
- Completeness gate: `Apply passport N/20` and **Finish Profile** when incomplete
- Saving a customer syncs passport fields into application answers so company apply can prefill ~95%
- When opened from Company apply **Complete profile** with a job query: a compact **This job** card lists only this posting’s missing questions; **Fill with AI** and **Save** sit at the top of that card; Fill proposes every missing fillable answer from this customer’s resume, profile, and saved answers (including experience confirmations); Save writes mapped profile fields and extra saved answers on that customer; **ATS score** (technical keywords) and **Optimize resume** sit on that card when a resume exists; a **Job description** box is filled with the grabbed JD; **Open new resume** after a Desktop file exists; Optimize status stays on that card; **Back to this job** returns to Pick customers
- Extra job answers persist on the customer (`application_answers`) and are reused for later jobs when the question is the same or similar
- Layout that stays readable toward ~100 customers (list first, then one detail)

## Out of scope

- Dice apply run from this screen
- Company mass apply queue, Chrome job read, customer checkboxes, or Start apply (Phase 1 pick-customers)
- Dice password / connect-session (Phase 2)
- Auto-Submit on Greenhouse or any ATS
- Admin applying as themselves
- Terminal or `.env` setup instructions in the UI
- Redis, LangGraph, Playwright MCP

## Decisions

- Admin login is not an applicant.
- A customer is one profile with everything needed to apply.
- High-level `/profiles`, low-level `/profiles/:email`.
- Switching customers must not mix answers.
- Company apply fill still uses the passport gate already in `flowService`.
- Complete profile from a job **consumes** stored questions from pick-customers. Profiles does not open Chrome and does not store questions on `job_links`.
- Human still owns Submit on company forms ([mission.md](../mission.md)).
