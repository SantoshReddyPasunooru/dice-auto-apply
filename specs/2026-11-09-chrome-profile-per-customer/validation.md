# Validation — Chrome profile per customer (Phase 1, subphase 5d)

Merge when an admin can assign a Chrome profile to a customer and runs for that customer open in that profile automatically.

## Checklist

1. `GET /api/chrome-profiles` returns a JSON array with at least one entry if Chrome is installed. Each entry has `directory` (e.g. "Profile 2"), `name` (display name from Chrome), and `email` (Google account). Returns `[]` if Chrome is not found — no error.
2. Customer detail screen (admin logged in, job in link): a **Chrome profile** dropdown appears in the Apply Passport section. It lists all profiles from `GET /api/chrome-profiles` plus a blank "Shared session (default)" option. Selecting one and saving persists it. Re-opening the customer shows the same selection.
3. Customer detail screen (non-admin): the Chrome profile dropdown is not visible.
4. Pick customers screen: each eligible customer row shows a small label for their assigned Chrome profile directory ("Profile 2") or "shared" if none assigned.
5. Start apply for one customer who has a Chrome profile assigned:
   - One Chrome window opens in that profile (the user sees their own bookmarks, theme, logged-in accounts if any).
   - The run's `session_id` is `apply-[timestamp]-[safeEmail]`, not the shared `batch_session`.
6. Start apply for two customers simultaneously — one has Profile 2, one has no profile:
   - Two Chrome windows open: one in Profile 2, one in the default playwright-cli session.
   - Both fill simultaneously without interfering with each other.
7. Start apply for two customers both using no Chrome profile: behaviour is unchanged from Phase 1.5 — one shared window, two tabs.
8. Remove the Chrome profile assignment from a customer (set to blank), save, start apply: Chrome opens in the default playwright-cli session. No error.
9. `chrome_profile` column exists on the `profiles` table. Setting it to null and re-reading the customer shows an empty dropdown selection.

## Not done if

- `GET /api/chrome-profiles` throws an error when Chrome is not installed (must return `[]`)
- Chrome profile dropdown is visible to non-admin users
- A customer with Profile 2 assigned opens in a shared batch window alongside other customers
- Two customers sharing the same Chrome profile open in the same Chrome window (each must still get a separate session and window)
- Removing the Chrome profile assignment causes an error or leaves a stale profile reference
- Assigned Chrome profile is not saved after clicking Save profile
- The run's `session_id` is the old shared `batch_session` format when a Chrome profile is assigned
- Customers without a Chrome profile assignment stop working (regression from Phase 1.5)
