# Validation — AI fill this job’s missing answers (Phase 1, third spec)

Merge when an admin with no coding background can do this in the dashboard, with no terminal.

## Checklist

1. Log in as admin. Open Company apply → a saved job → Pick customers → **Complete profile** for a customer who still needs this job’s answers. The **This job** card lists the missing questions and shows **Fill with AI** and **Save** together at the top of that card.
2. Click **Fill with AI**. The button says **Filling answers…** then the fields fill. Acknowledgements / consent / certify-true-and-accurate show **Yes**. A hybrid office question shows **Yes** (plus relocation justification when it is a text box). Skill/experience confirmations and “describe your experience” questions have answers drawn from **this** customer’s resume or saved details — they are not left empty for the admin to invent.
3. Other missing questions (identify as, reside, and similar) have proposed values from this customer’s profile, EEO, saved answers, or a decline option — not from another customer.
4. Edit one filled value if you want. Click **Save** on the This job card (not only the Save profile further down). Message is ordinary English. Missing questions that now have values leave the card. **Back to this job**: that customer can be eligible. Chrome does not open.
5. Open a **different** saved job that asks a similar question (same topic, different wording). Complete profile for the same customer. Fill with AI (or the gaps list) reuses the stored answer so the admin does not type it again. Then open the same customer from **All customers** (no job in the link): no This job card, no Fill with AI, no extra Save on a missing-questions card. Values still saved.
6. If the AI call cannot run, reused answers plus acknowledgements and hybrid Yes still appear. The rest stay empty. The admin sees “Could not fill these answers. Try Fill with AI again.” They can type the rest and Save.
7. No Chrome fill. No Submit on a live form. No Dice. **Start apply** stays off.

## Automated

Existing job-picks and profile tests stay green. New tests: acknowledgement labels propose Yes without a chat call; hybrid office-presence proposes Yes (and relocation justification when there are no options); experience-confirmation and “describe your experience” leftover questions are sent to chat with resume text and return a non-empty value when the mock model answers; similar saved answers reuse on a different label for the same customer; dropdown output is one of the stored options; OpenRouter path is used when a key is set (mocked fetch); chat failure still returns reused + rule-based answers; proposals for customer A do not include customer B; fill does not persist until Save; human-only essay labels are not sent; “describe your experience with X” is not treated as a human-only essay.

## Not done if

- Admin must paste answers by hand for acknowledgements **or** for experience / “describe your experience” questions the resume already covers
- Hybrid office-presence stays empty or answers No when the customer is open to relocation
- Fill with AI saves without **Save**
- This job card has Fill with AI but no **Save** next to it
- Saved answers do not reuse on a later job with a similar question
- Fill with AI opens Chrome or types on the company site
- Another customer’s details appear in the proposed answers
- Dropdowns receive a paragraph that is not an option
- Opening the customer with no job still shows Fill with AI
- This slice ships Optimize resume, parallel apply, human Submit, close/record, or Dice
