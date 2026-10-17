# Per-User Dashboard Design

## Goal
Make the dashboard fully user-isolated so every authenticated account sees only its own data. A brand-new user must start with an empty dashboard. Existing historical data must remain available only to the account that owns it and must never appear as shared/global data.

## Current Problem
The dashboard currently mixes user-specific profile data with legacy shared data sources. Some statistics, recruiter counts, and historical records can be loaded from shared CSV or process-level storage when a per-user source is missing. That causes a new account to see pre-existing results.

## Design Summary
The backend becomes the source of truth for ownership. Every record that can appear on the dashboard is scoped to one authenticated user. The frontend only renders data returned for the current session. There is no fallback to global dashboard data.

## Data Ownership Rules
- `users` stores login identity and session ownership.
- `profiles` stores one profile per user account.
- `resumes` stores resume metadata per user account.
- `auth_sessions` stores active login sessions.
- `service_runs`, `service_events`, `jobs`, `recruiters`, `gmail_threads`, `gmail_actions`, `linkedin_posts`, `linkedin_outreach_actions`, `linkedin_applications`, `dice_jobs`, `handshake_jobs`, `company_sessions`, `company_jobs`, `resume_tailor_history`, `resume_tailor_fields`, `connection_states`, and `credentials` must all be tied to the signed-in user through `profile_id` or equivalent ownership fields.

## API Flow
1. The user logs in with email and password.
2. The backend issues an auth token and resolves the current user from that token.
3. Every dashboard API request is evaluated in the context of that user.
4. Dashboard endpoints return only rows owned by the authenticated user.
5. The frontend stores the token and uses it for subsequent requests and the live event stream.

## Dashboard Behavior
- New accounts start with zero counts, empty activity, empty errors, and disconnected connection badges.
- Existing accounts continue to see only their own historical records.
- Stats cards, activity feed, error feed, job lists, recruiter lists, and connection state are all user-scoped.
- The SSE stream must be filtered by the current user so one account cannot receive another account’s live updates.

## Legacy Data Handling
The existing seeded account keeps the historical data already present in the project. New users do not inherit that history.

Legacy global sources must not be used as a fallback for dashboard rendering. If old CSV or file-based data exists, it can only be migrated into the owning account or archived outside the active dashboard path.

## Migration Rules
- Preserve existing data for the seeded account.
- Create no default dashboard records for a brand-new account.
- When legacy records are imported, attach them to the correct user before they become visible in the app.
- Never show shared aggregates to a new account just because a user-specific file is missing.

## Verification
The implementation is correct only if all of the following are true:
- a new account opens to an empty dashboard
- the seeded account still sees its own history
- `/api/stats` returns only the signed-in user’s metrics
- `/api/activity` and `/api/errors` are user-scoped
- the dashboard never reads from a global fallback source

## Test Coverage
- login and session lookup for the current user
- user-scoped dashboard stats
- empty dashboard behavior for a new account
- isolation between two different users
- SSE stream scoped to one user
