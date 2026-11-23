# Plan — Chrome profile per customer (Phase 1, subphase 5d)

Each customer is linked to one Chrome profile that already exists on this machine (e.g. "Profile 2", "Profile 5"). When a run starts, Chrome opens in **that customer's profile** — their saved passwords, cookies, and login sessions on job sites are available automatically. For 3 customers, 3 Chrome windows open simultaneously, each in a different profile. No customer ever runs inside another customer's profile.

This extends Phase 1.5 (Independent tabs): instead of sharing one Chrome window and opening tabs inside it, each customer gets their own Chrome window launched in their own profile.

Guidance: [specs/mission.md](../mission.md), [specs/tech-stack.md](../tech-stack.md), [specs/roadmap.md](../roadmap.md). No Redis. No LangGraph. No auto-Submit.

---

## Files to create

| File | Purpose |
|------|---------|
| `backend/src/services/chromeProfileService.js` | List Chrome profiles on this machine, resolve user-data-dir + profile-directory |

## Files to modify

| File | Change |
|------|--------|
| `backend/src/db/schema.sql` | Add `chrome_profile` column to `profiles` |
| `backend/src/db/database.js` | `ensureColumn` migration for `chrome_profile` |
| `backend/src/models/profileModel.js` | Include `chrome_profile` in upsert / get |
| `backend/src/routes/api.js` | Add `GET /chrome-profiles` route |
| `backend/src/services/applyRunService.js` | Pass profile flags to `openHeaded` per customer; one window per customer instead of shared batch window |
| `backend/src/lib/playwrightCli.js` | Accept `chromeUserDataDir` + `chromeProfileDir` on `openHeaded` and pass to playwright-cli |
| `frontend/src/pages/ProfilesPage.jsx` | Add Chrome profile picker on the customer detail card |
| `frontend/src/pages/CompanyApplyCustomersPage.jsx` | Show which Chrome profile each customer uses |

---

## 1. Schema

**`backend/src/db/schema.sql`** — add after `years_experience`:
```sql
chrome_profile  TEXT    -- e.g. "Profile 2"; null = use playwright-cli default session
```

**`backend/src/db/database.js`** — append to `migrateSchema`:
```js
ensureColumn(db, 'profiles', 'chrome_profile', 'TEXT');
```

---

## 2. `chromeProfileService.js` (new)

Reads Chrome's `Local State` JSON to get profile display names and returns a list the UI can show.

```js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME_DATA_DIRS = [
  path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome'),  // macOS
  path.join(os.homedir(), '.config', 'google-chrome'),                              // Linux
  path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data'),    // Windows
];

export function chromeDataDir() {
  return CHROME_DATA_DIRS.find((d) => fs.existsSync(d)) || null;
}

export function listChromeProfiles() {
  const dataDir = chromeDataDir();
  if (!dataDir) return [];

  let infoMap = {};
  try {
    const localState = JSON.parse(fs.readFileSync(path.join(dataDir, 'Local State'), 'utf8'));
    infoMap = localState?.profile?.info_cache || {};
  } catch { /* ignore */ }

  const profiles = [];
  // Always include Default
  const dirs = fs.readdirSync(dataDir).filter((name) =>
    name === 'Default' || /^Profile \d+$/.test(name),
  );

  for (const dir of dirs) {
    const info = infoMap[dir] || {};
    profiles.push({
      directory: dir,                                           // "Profile 2"
      name: info.name || info.gaia_name || dir,                // "Adam Smith"
      email: info.user_name || '',                             // "adam@gmail.com"
    });
  }
  return profiles;
}

export function profileFlags(chromeProfile) {
  const dataDir = chromeDataDir();
  if (!dataDir || !chromeProfile) return null;
  return { userDataDir: dataDir, profileDirectory: chromeProfile };
}
```

---

## 3. `api.js` — new route

```js
import * as chromeProfileService from '../services/chromeProfileService.js';
// after requireAuth:
api.get('/chrome-profiles', (req, res) => {
  res.json(chromeProfileService.listChromeProfiles());
});
```

---

## 4. `profileModel.js` — include `chrome_profile`

In `upsertProfile`, read and write `chrome_profile` from the data object alongside the other profile fields. In `getProfileRow`, include `chrome_profile` in the returned object.

---

## 5. `playwrightCli.js` — pass profile flags to `openHeaded`

```js
// Updated signature:
export function openHeaded(url, { session, userDataDir, profileDirectory } = {}) {
  const args = [];
  if (session) args.push(`-s=${session}`);
  if (userDataDir)      args.push(`--user-data-dir=${userDataDir}`);
  if (profileDirectory) args.push(`--profile-directory=${profileDirectory}`);
  args.push('open', url, '--headed');
  const child = spawn('playwright-cli', args, {
    cwd: config.projectRoot,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return { ok: true, headed: true, url, session, pid: child.pid };
}
```

---

## 6. `applyRunService.js` — one window per customer

**Current behaviour**: one shared `batch_session` Chrome window, one tab per customer.

**New behaviour**: each customer gets their own `openHeaded` call with their Chrome profile flags.

```js
// Per-customer session (not shared):
const customerSession = `apply-${Date.now()}-${safeEmail(run.email)}`;

const flags = profileFlags(person.chrome_profile); // null if not set

openHeaded(job.url, {
  session: customerSession,
  userDataDir:      flags?.userDataDir      || undefined,
  profileDirectory: flags?.profileDirectory || undefined,
});

// Store the session on the run so fill commands use the right window:
updateRun(run.id, { session_id: customerSession });
```

When `chrome_profile` is null, the existing playwright-cli session (ephemeral / default) is used as before — no regression.

---

## 7. Frontend — Chrome profile picker

### `ProfilesPage.jsx` — customer detail

Add a **Chrome profile** field inside the Apply Passport card (admin-only, below work_auth):

```jsx
{isAdmin && (
  <Field label="Chrome profile">
    <select
      value={form.chrome_profile || ''}
      onChange={(e) => setField('chrome_profile', e.target.value || null)}
    >
      <option value="">Shared session (default)</option>
      {chromeProfiles.map((p) => (
        <option key={p.directory} value={p.directory}>
          {p.name}{p.email ? ` · ${p.email}` : ''} ({p.directory})
        </option>
      ))}
    </select>
  </Field>
)}
```

Load `chromeProfiles` once on mount via `GET /api/chrome-profiles`.

### `CompanyApplyCustomersPage.jsx` — customer row

Add a small badge / tooltip showing the Chrome profile directory assigned to each customer. If none assigned, show "shared session" in muted text.

---

## 8. Verification

1. `GET /api/chrome-profiles` returns the Chrome profiles present on this machine (e.g. Default, Profile 2, Profile 5) with display name and email.
2. Admin opens customer Adam → selects "Profile 2" → saves profile.
3. Admin starts apply for Adam + Bob (Bob has no Chrome profile assigned).
   - Two `openHeaded` calls: Adam's uses `--user-data-dir=... --profile-directory=Profile 2`; Bob's uses no profile flags (default session).
   - Two Chrome windows open side by side, each on the job application page.
4. If Adam's profile is already logged in to that job site, the form pre-fills his credentials automatically.
5. Removing a Chrome profile from the customer (setting to blank) falls back to the shared session behaviour with no error.
