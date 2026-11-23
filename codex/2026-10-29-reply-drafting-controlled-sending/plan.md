# Phase 5 Plan: Reply Drafting and Controlled Sending

## Feature outcome

Customer Gmail profiles will be able to prepare a reply for a selected conversation, review it, and approve it before anything is sent. The system will keep the reply attached to the correct Gmail conversation and customer account.

This plan is written for non-technical managers. Each group is intentionally small so progress can be reviewed independently.

## 1. Prepare a reply from one conversation

**Business outcome:** A manager can open a recruiter conversation and ask the system to prepare a useful reply without rewriting the conversation context.

**What will be delivered:** The draft will use only the selected customer’s conversation and approved profile information. It will identify the intended recipient and keep the original conversation reference.

**Codex-owned area and dependencies:** Gmail conversation review, customer profile context, and the draft record. This depends on the existing profile and inbox records.

**Completion condition:** A manager can request a draft from one selected conversation and see the proposed recipient, subject, body, customer profile, and source conversation.

## 2. Review and edit the draft

**Business outcome:** A manager can understand and change the proposed reply before approving it.

**What will be delivered:** The dashboard will clearly show the draft, the customer account that will send it, the recipient, and any important warnings. The manager can edit the draft before approval.

**What is deliberately not included:** Automatic sending, automatic approval, and attachments are outside this phase. The first version will not attach a resume or any other file by default.

**Codex-owned area and dependencies:** Draft review state and the Gmail dashboard. This depends on the draft created in Group 1.

**Completion condition:** A manager can save an edited draft, see which customer account it belongs to, and understand that it has not been sent.

## 3. Validate the send safely

**Business outcome:** The system prevents a reply from going to the wrong person, wrong account, wrong conversation, or being sent twice.

**What will be delivered:** Before approval, the system will check the recipient, sender identity, conversation reference, approval state, and duplicate-send protection. Failed checks will explain what must be corrected.

**Codex-owned area and dependencies:** Gmail send boundary, customer profile isolation, and send-attempt records. This depends on the profile authorization and conversation identifiers.

**Completion condition:** Invalid or ambiguous sends are stopped before Gmail is contacted, and valid sends are linked to exactly one customer profile and conversation.

## 4. Require explicit approval and record the result

**Business outcome:** No reply is sent accidentally, and managers can later understand what happened.

**What will be delivered:** Every send requires a separate explicit approval action immediately before sending. The system records who approved it, which customer profile and conversation were used, when the attempt happened, and whether Gmail accepted or rejected it.

**What is deliberately not included:** Approval for one conversation will not approve future replies. Automatic follow-up sending is not included.

**Codex-owned area and dependencies:** Approval state, audit history, and safe retry behavior. This depends on the validation checks in Group 3.

**Completion condition:** A successful send has a complete audit record, and retrying the same approved action cannot create a duplicate email.

## 5. Handle failure and recovery

**Business outcome:** A temporary Gmail failure does not create uncertainty or cause a duplicate reply.

**What will be delivered:** The system will distinguish rejected, unavailable, expired, and duplicate-send outcomes. A failed attempt will remain visible, will not be reported as sent, and can be safely retried only when the system confirms that retrying is safe.

**Codex-owned area and dependencies:** Send-attempt status, idempotency protection, and profile-scoped error handling. This depends on the send boundary in Group 3 and audit records in Group 4.

**Completion condition:** Test failures leave the draft and audit history intact, and recovery behavior is clear to a manager.

## Review boundary

This phase stops after the three Phase 5 specification files. Implementation and any integration with application code require a separate explicit request.
