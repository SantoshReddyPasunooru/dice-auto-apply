# OTP Highlighting Validation

## Manager-facing acceptance checks

- An email containing a clearly labeled verification code shows an OTP highlight in the selected customer Gmail tab.
- The detected value is visible immediately in plain text.
- The highlight identifies the source message and customer profile.
- An email containing only dates, prices, phone numbers, job IDs, or tracking numbers does not show a false OTP.
- An email with multiple ambiguous numeric values does not cause the system to guess.
- A message without an OTP shows a clear “No OTP detected” state when requested.
- A malformed or unsupported message does not prevent the rest of the inbox from loading.
- Opening a different customer profile cannot show the previous customer’s code.
- Gmail message state is unchanged by detection.

## Technical evidence

### Detection tests

- Test numeric codes such as six-digit verification values.
- Test supported alphanumeric codes when OTP context is explicit.
- Test common OTP phrases in subject and message preview.
- Test case, punctuation, whitespace, and line-break variations.
- Test rejection of dates, times, salaries, phone numbers, job IDs, and tracking numbers without OTP context.
- Test multiple candidates and confirm deterministic selection or safe no-result behavior.
- Test HTML-escaped and plain-text message previews.

### Dashboard and contract tests

- Confirm the response includes profile ID, message ID, detection state, candidate value, confidence or rule reason, and source location.
- Confirm the dashboard displays the code only for the selected profile.
- Confirm no-result and analysis-error states render without breaking conversation review.
- Confirm the highlight does not mutate the stored Gmail message.

### Isolation and privacy tests

- Create two synthetic profiles with different OTP messages and confirm each sees only its own result.
- Confirm an unscoped or mismatched profile request is rejected.
- Confirm OTP values do not appear in normal logs, error responses, analytics, or shared caches.
- Confirm stale results are cleared when switching profiles or disabling access.

### Failure behavior

- Simulate missing message content and return a safe analysis-error state.
- Simulate provider authorization failure without exposing message content.
- Simulate a parser exception and confirm other messages still load.
- Confirm repeated review is deterministic and does not create duplicate stored OTP records.

### Offline-test expectations

- Default tests use synthetic messages and do not require Gmail credentials or network access.
- Gmail provider calls are injected behind fakes.
- Any live Gmail test must be explicitly opt-in and use a dedicated test account.

## Merge readiness

The feature is ready for review only when:

1. All manager-facing acceptance checks pass.
2. Detection, false-positive, parsing, dashboard, isolation, privacy, and failure tests pass.
3. No OTP value is written to ordinary logs or shared storage.
4. The feature remains read-only against Gmail.
5. The result is always tied to one customer profile and source message.
6. The implementation remains inside the Codex-owned boundary or uses an explicitly approved adapter.
