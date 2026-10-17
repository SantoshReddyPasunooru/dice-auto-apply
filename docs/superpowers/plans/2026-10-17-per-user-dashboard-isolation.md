# Per-User Dashboard Isolation Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every dashboard-visible data source user-isolated so a new account starts with an empty dashboard and existing history stays attached only to the account that owns it.

**Architecture:** Move the backend to explicit per-user ownership. Dashboard reads must come from user-scoped database rows or user-scoped files, never from shared fallback files. The auth middleware will expose the current profile id/email, model layers will write and read with that ownership key, and legacy flat files will be migrated only for the seeded owner account.

**Tech Stack:** Node.js, Express, SQLite, native `node:test`, existing React/Vite frontend unchanged unless a verification bug shows up.

## Global Constraints
- A brand-new authenticated user must see zero dashboard counts, empty activity, empty errors, and disconnected setup/status badges.
- Existing history must remain available only to the seeded owner account.
- Dashboard reads must never fall back to global shared CSV/JSON data for a different user.
- Keep the current bearer-token auth flow and the `/api/stream/:feature?auth=...` SSE pattern.
- Do not add new runtime dependencies.

---

### Task 1: Add explicit per-user ownership plumbing

**Files:**
- Modify: `backend/src/config/index.js`
- Modify: `backend/src/db/database.js`
- Modify: `backend/src/models/profileModel.js`
- Modify: `backend/src/controllers/authController.js`
- Modify: `backend/src/middleware/http.js`
- Modify: `backend/src/services/dataService.js`
- Modify: `backend/src/services/linkedinService.js`
- Modify: `backend/src/services/profileService.js`

**Interfaces:**
- Produces: `config.projectRoot` and `config.dbPath` env overrides for test isolation.
- Produces: `profileModel.getProfileId(email)` and `profileModel.getProfileRow(email)` so auth and services can resolve the owning profile cleanly.
- Produces: `dataService.userPaths(email)` for per-user CSV/JSON storage and `dataService.migrateLegacyUserData(email)` for copying legacy global files into the seeded owner account only.
- Produces: `req.profileId` in `attachAuth`, alongside `req.profileEmail`.

- [ ] **Step 1: Write the failing test**

Create `backend/test/dashboard-isolation.test.js` with a first test that proves a new account does not inherit the legacy flat LinkedIn config or Gmail/setup state:

```js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('new user does not inherit legacy flat dashboard state', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-dashboard-'));
  process.env.DICE_PROJECT_ROOT = tmpRoot;
  process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

  const { initDatabase } = await import('../src/db/database.js');
  const { saveProfile, setupStatus } = await import('../src/services/profileService.js');
  const { getConfig } = await import('../src/services/linkedinService.js');

  initDatabase();
  saveProfile('new.user@example.com', { name: 'New User' });

  assert.deepEqual(setupStatus('new.user@example.com'), {
    profile: true,
    resume: false,
    gmail: false,
    email: 'new.user@example.com',
  });
  assert.equal(getConfig('new.user@example.com').keywords, 'gen ai');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test backend/test/dashboard-isolation.test.js`

Expected: failure because the new ownership helpers and env overrides do not exist yet.

- [ ] **Step 3: Implement the ownership plumbing**

Add the per-user path helpers and the migration helper in `backend/src/services/dataService.js`, then wire `profileModel` and auth to expose profile ids:

```js
export function userPaths(email) {
  const dir = projectFile('user-data', safeEmail(email));
  return {
    dir,
    applied: path.join(dir, 'applied_jobs.csv'),
    companyApplied: path.join(dir, 'external_applied_jobs.csv'),
    handshake: path.join(dir, 'handshake_applied_jobs.csv'),
    linkedinApplied: path.join(dir, 'linkedin_applied_jobs.csv'),
    recruiters: path.join(dir, 'recruiters.csv'),
    linkedinConfig: path.join(dir, 'linkedin_config.json'),
    gmailCredentials: path.join(dir, 'gmail_credentials.json'),
    tailorHistory: path.join(dir, 'resume_tailor_history.json'),
  };
}
```

Backfill the seeded owner account once at startup by copying any legacy flat files into that account’s directory, and make new accounts create empty user-data folders instead of reading legacy globals.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test backend/test/dashboard-isolation.test.js`

Expected: pass, with `setupStatus()` and `getConfig()` returning user-empty defaults for the new account.

- [ ] **Step 5: Commit**

```bash
git add backend/src/config/index.js backend/src/db/database.js backend/src/models/profileModel.js backend/src/controllers/authController.js backend/src/middleware/http.js backend/src/services/dataService.js backend/src/services/linkedinService.js backend/src/services/profileService.js backend/test/dashboard-isolation.test.js
git commit -m "feat: add per-user ownership plumbing"
```

### Task 2: Scope dashboard data, runs, and live feeds to the current user

**Files:**
- Modify: `backend/src/models/jobModel.js`
- Modify: `backend/src/models/recruiterModel.js`
- Modify: `backend/src/models/runModel.js`
- Modify: `backend/src/services/jobService.js`
- Modify: `backend/src/services/recruiterService.js`
- Modify: `backend/src/services/runService.js`
- Modify: `backend/src/controllers/jobController.js`
- Modify: `backend/src/controllers/recruiterController.js`
- Modify: `backend/src/controllers/runController.js`
- Modify: `backend/src/services/resumeTailorService.js`
- Modify: `backend/src/controllers/resumeController.js`

**Interfaces:**
- Consumes: `req.profileEmail` and `req.profileId` from auth middleware.
- Produces: user-scoped job counts, recruiter counts, activity feed, error feed, and SSE stream output.
- Produces: run buffers keyed by user plus feature, so one account cannot see another account’s live process output.

- [ ] **Step 1: Write the failing test**

Extend `backend/test/dashboard-isolation.test.js` with these two tests:

```js
test('dashboard stats are isolated per user', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-dashboard-'));
  process.env.DICE_PROJECT_ROOT = tmpRoot;
  process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

  const { initDatabase, getDb } = await import('../src/db/database.js');
  const { saveProfile } = await import('../src/services/profileService.js');
  const { statsFor } = await import('../src/services/jobService.js');

  initDatabase();
  saveProfile('owner@example.com', { name: 'Owner' });
  saveProfile('new.user@example.com', { name: 'New User' });

  const db = getDb();
  db.prepare(`
    INSERT INTO jobs (profile_email, source, status, job_title, created_at)
    VALUES (?, 'dice', 'applied', 'Old Job', datetime('now'))
  `).run('owner@example.com');

  assert.deepEqual(statsFor('new.user@example.com'), {
    dice_applied: 0,
    dice_errors: 0,
    company_applied: 0,
    company_errors: 0,
    recruiters_total: 0,
    recruiters_replied: 0,
    interviews: 0,
  });
});
```

```js
test('run activity only returns the current users buffer', async () => {
  const { appendLog, logs } = await import('../src/services/runService.js');

  appendLog('owner@example.com', 'dice_apply', 'owner-only line');
  appendLog('new.user@example.com', 'dice_apply', 'new-user line');

  assert.equal(logs('new.user@example.com', 'dice_apply').length, 1);
  assert.equal(logs('new.user@example.com', 'dice_apply')[0].line, 'new-user line');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test backend/test/dashboard-isolation.test.js`

Expected: failure because the model and service layers still read and write shared state.

- [ ] **Step 3: Implement the scoped models and services**

Update the storage/query layer so each table uses the current profile ownership key, and the run service keeps buffers and subscriptions keyed by user plus feature:

```js
const key = (email, feature) => `${email}::${feature}`;
```

Use `profile_id` where the schema already supports it, and keep `profile_email` as the compatibility field for existing rows. Scope these code paths:

- `jobModel.replaceJobs()`, `listJobs()`, and `countJobs()`
- `recruiterModel.replaceRecruiters()` and `listRecruiters()`
- `runModel.insertRun()`, `finishRun()`, and `recentRuns()`
- `jobService.jobsFor()` and `statsFor()`
- `recruiterService.listRecruiters()`
- `runService.start()`, `stop()`, `processMap()`, `logs()`, `subscribe()`, `activity`, and `errors`
- `resumeTailorService.history()` and `resumeController.tailorHistory()`

Make sure the live stream endpoint only subscribes to the current user’s buffer and never to a shared feature buffer.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test backend/test/dashboard-isolation.test.js`

Expected: pass, with the new account seeing zero stats and only its own run buffer entries.

- [ ] **Step 5: Commit**

```bash
git add backend/src/models/jobModel.js backend/src/models/recruiterModel.js backend/src/models/runModel.js backend/src/services/jobService.js backend/src/services/recruiterService.js backend/src/services/runService.js backend/src/controllers/jobController.js backend/src/controllers/recruiterController.js backend/src/controllers/runController.js backend/src/services/resumeTailorService.js backend/src/controllers/resumeController.js backend/test/dashboard-isolation.test.js
git commit -m "feat: scope dashboard data by user"
```

### Task 3: Add backend test script and final verification

**Files:**
- Modify: `backend/package.json`
- Modify: `backend/test/dashboard-isolation.test.js`

**Interfaces:**
- Produces: a real backend test command so the dashboard isolation test can be run consistently.
- Produces: a single verification path that covers auth, dashboard emptiness, and user isolation.

- [ ] **Step 1: Write the failing test runner change**

Update the backend test script so the repo can run `npm test` instead of requiring raw `node --test`:

```json
{
  "scripts": {
    "test": "node --test"
  }
}
```

- [ ] **Step 2: Run the test command to verify it fails or is unavailable**

Run: `cd backend && npm test`

Expected: either the script is missing now, or it runs the new isolation test and exposes any remaining leaks.

- [ ] **Step 3: Implement the script and any last cleanup**

Add the script above and make any final test-only cleanup needed so the suite is stable under a temp `DICE_PROJECT_ROOT` and `DICE_DB_PATH`.

- [ ] **Step 4: Run the full verification**

Run:

```bash
cd backend && npm test
cd ../frontend && npm run build
```

Expected:
- backend tests pass
- frontend build passes without needing UI changes
- a fresh account starts empty while the seeded account keeps its own history

- [ ] **Step 5: Commit**

```bash
git add backend/package.json backend/test/dashboard-isolation.test.js
git commit -m "test: add dashboard isolation verification"
```
