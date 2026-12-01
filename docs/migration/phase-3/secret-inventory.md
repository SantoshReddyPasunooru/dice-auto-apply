# Configuration and secret inventory

Generated from configuration templates and runtime references. This document
contains names and storage locations only; it intentionally contains no values.

## Environment names

Secret-bearing names:

- `OPENROUTER_API_KEY`
- `APIFY_TOKEN`
- `DICE_PASSWORD`
- `DICE_EMAIL` (account identifier; treat as sensitive)
- `GOOGLE_API_KEY` / Google OAuth client configuration used by ADK and Gmail

Non-secret runtime configuration includes `DICE_MODE`, `SESSION_DIR`, `CDP_URL`,
`SEARCH_QUERY`, `POSTED_DATE`, `EASY_APPLY`, the `APPLICATION_*` controls,
`OLLAMA_*` model/host settings, `PORT`, `DICE_DB_PATH`, `PYTHON`, and
`GMAIL_AUTO_SYNC_INTERVAL_MS`.

## Local secret stores

- `.env` — runtime environment values; ignored by Git.
- `data/gmail_credentials.json` — OAuth client material; ignored by Git.
- `data/gmail_token.json` and profile-scoped Gmail tokens — refresh tokens; ignored.
- `data/application-secrets/` — generated employer credentials; ignored.
- `data/employer-accounts/` — employer account state; ignored.
- `data/user-data/` — profile-scoped legacy files and credentials; ignored.
- browser session directories configured by `SESSION_DIR` — cookies/session state.

## Migration rule

The ADK layer receives secret references or capability handles, never raw secret
values. `secret_inventory.py` discovers names without reading values, and
`persistence_migration.py` redacts sensitive columns in snapshots. Credential
rotation and provider-specific OAuth migration remain explicit operational steps
for the later rollout phase.
