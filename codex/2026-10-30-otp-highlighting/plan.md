# OTP Highlighting Plan

## Feature outcome

When a customer receives an email containing a one-time passcode, the manager can recognize the code immediately inside that customer’s Gmail tab. The code is highlighted in the message view without changing the original Gmail message.

## 1. Detect possible one-time passcodes

**Business outcome:** Relevant security and verification emails are easy to recognize.

**What will be delivered:** The system will inspect the subject and safe message preview for common one-time-passcode wording and numeric or alphanumeric code patterns. Detection will remain conservative so ordinary dates, job IDs, salaries, and phone numbers are not treated as codes.

**Affected Codex-owned area and dependencies:** Gmail message review and the existing profile-scoped message model.

**Completion condition:** Synthetic messages containing common OTP wording are detected, while ordinary numbers without OTP context are not.

## 2. Highlight the code in the customer Gmail tab

**Business outcome:** A manager can find the passcode without searching through the email.

**What will be delivered:** Detected codes will appear in a clearly labeled OTP area in the selected customer’s Gmail tab and will be visually highlighted near the source message. The value will be shown immediately in plain text, as selected.

**What is deliberately not included:** The system will not edit Gmail messages, mark mail as read, move mail, copy the code automatically, or send the code anywhere.

**Affected Codex-owned area and dependencies:** Gmail dashboard message rendering and the profile-scoped inbox review response.

**Completion condition:** A manager can open the relevant message and see the detected code, its source message, and the detection explanation.

## 3. Keep OTP data isolated and temporary

**Business outcome:** A passcode for one customer cannot appear in another customer’s Gmail tab.

**What will be delivered:** Detection results will remain tied to the selected customer profile and source Gmail message. The system will not create a separate long-term OTP store.

**Affected Codex-owned area and dependencies:** Profile-scoped message access, temporary derived display data, and privacy controls.

**Completion condition:** Isolation tests prove that profile A cannot retrieve or display profile B’s detected code.

## 4. Explain and recover from detection problems

**Business outcome:** Managers can trust what they see and understand when no code was found.

**What will be delivered:** The dashboard will distinguish “OTP found,” “no OTP detected,” and “message could not be analyzed.” A detection failure will not prevent the rest of the inbox from loading.

**Affected Codex-owned area and dependencies:** Message parsing, dashboard status display, and safe error handling.

**Completion condition:** Malformed, unsupported, or incomplete messages fail safely without exposing unrelated numeric content.

## Review boundary

This specification covers OTP detection and highlighting only. It does not implement reply drafting, sending, or other Phase 5 work.
