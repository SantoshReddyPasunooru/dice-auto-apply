# Requirements — Chrome profile per customer (Phase 1, subphase 5d)

## Context

Runs today share one Chrome window (batch_session) and open one tab per customer. This means all customers share the same browsing session — no saved passwords or cookies are available unless the admin logs in manually during the run. This spec isolates each customer into their own Chrome profile that already exists on this machine, so saved logins and cookies are available automatically for each customer.

## In scope

- **Chrome profile assignment** on the customer detail screen (admin-only): a dropdown that lists the Chrome profiles present on this machine (directory name, display name, Google account email). One profile per customer. Blank = use the default playwright-cli session (current behaviour).
- **`GET /api/chrome-profiles`**: returns `[{ directory, name, email }]` by reading `~/Library/Application Support/Google/Chrome/Local State` (macOS) or the platform equivalent. Returns empty array if Chrome is not installed.
- **`chrome_profile` column** on `profiles` table (nullable TEXT). Stored and returned alongside the other profile fields.
- **`openHeaded` extended**: accepts `userDataDir` and `profileDirectory` flags and passes `--user-data-dir` and `--profile-directory` to playwright-cli. No change when both are null.
- **Per-customer Chrome window**: when a run starts and the customer has a Chrome profile assigned, a separate `openHeaded` call is made for that customer instead of opening a new tab in the shared batch window. Session ID is `apply-[timestamp]-[safeEmail]`.
- **Fallback to shared session**: customers with no Chrome profile assigned continue to work exactly as before — shared batch window, one tab per customer.
- **Pick customers screen**: show assigned Chrome profile directory next to each customer row (muted, small text). If none assigned, show "shared" in muted text.

## Out of scope

- Creating or deleting Chrome profiles from within the app
- Syncing Chrome profile data or passwords
- Running the same customer in two different profiles at once
- Dice, LinkedIn, or Handshake (this spec is for company apply only)
- Auto-Submit
- Any change to Gmail, resume optimize, or fill-with-AI logic

## Decisions

- **Read-only Chrome profile list**: The app only reads the Local State file — it never writes to Chrome's profile directory. Creating or deleting profiles remains Chrome's responsibility.
- **playwright-cli flag support**: `--user-data-dir` and `--profile-directory` are standard Chromium CLI flags. playwright-cli passes unknown flags through to Chrome. If a flag is not supported, the run falls back gracefully to the default session.
- **Per-customer session ID**: `apply-[timestamp]-[safeEmail]` keeps session IDs unique per customer even when multiple runs start simultaneously.
- **No shared batch window when profiles differ**: if customer A uses Profile 2 and customer B uses Profile 5, they cannot share one Chrome window. Each gets their own `openHeaded` call. Customers without a Chrome profile assignment still share a batch window among themselves (existing behaviour).
- **Admin-only**: only admins can see and change the Chrome profile assignment. The field does not appear for non-admin users.

## Mandatory revision — customer sign-in and exclusive routing

This section supersedes all optional assignment, shared-session fallback, and graceful default-session fallback language above and in the original plan/validation.

- Before any job is opened or filled (including retries), the customer must have an existing assigned Chrome profile whose signed-in Google email matches the customer email, case-insensitively. Missing, deleted, unsigned-in, or mismatched profiles block the request with an actionable error.
- Open and fill the job exclusively in that assigned customer profile. Never fall back to a temporary, shared, default, or different customer's profile when launch fails.
- Chrome sign-in is performed by the customer in Chrome before applying. Gmail OAuth authorization does not establish Chrome sign-in. Local State email is a local identity preflight, not proof that remote cookies remain valid.
- Validate the actual launched browser identity and profile before navigating or filling. Unsupported CLI profile options or a locked profile must fail closed. Browser launch integration remains unverified until an end-to-end test confirms actual profile routing.
- Acceptance: unsigned-in and mismatched profiles cannot start or retry; two customers open only in their respective signed-in profiles; launch failure never opens a fallback browser.
