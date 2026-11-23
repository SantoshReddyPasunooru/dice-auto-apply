import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fork } from 'node:child_process';
import { config } from '../config/index.js';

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

  let dirs;
  try {
    dirs = fs.readdirSync(dataDir).filter((name) =>
      name === 'Default' || /^Profile \d+$/.test(name),
    );
  } catch {
    return [];
  }

  const profiles = [];
  for (const dir of dirs) {
    const info = infoMap[dir] || {};
    profiles.push({
      directory: dir,
      name: info.name || info.gaia_name || dir,
      email: info.user_name || '',
    });
  }
  return profiles;
}

// Only verified dedicated customer profiles may be used. Never copy Chrome data.
export function profileFlags(chromeProfile, customerEmail) {
  const email = String(customerEmail || '').trim().toLowerCase();
  const flags = customerSetupFlags(email);
  let verified;
  try { verified = JSON.parse(fs.readFileSync(path.join(flags.userDataDir, 'verified.json'), 'utf8')); } catch { /* setup required */ }
  if (chromeProfile !== 'Customer automation' || !email || verified?.email?.toLowerCase() !== email || !fs.existsSync(path.join(flags.userDataDir, 'Default'))) {
    throw Object.assign(new Error(`${email || 'This customer'}: dedicated Chrome setup is required. Click Set up / open customer Chrome, sign in as this customer, then Verify sign-in. Original Chrome profiles such as Default or Profile 7 cannot be used or copied.`), { status: 400 });
  }
  return flags;
}

export function prepareCustomerChrome(flags, email) {
  const expected = profileFlags('Customer automation', email);
  if (!flags?.managed || flags.userDataDir !== expected.userDataDir || flags.profileDirectory !== expected.profileDirectory) {
    throw new Error('Only this customer’s verified dedicated Chrome profile can be opened. Complete customer Chrome setup first.');
  }
  return expected;
}

export function customerSetupFlags(email) {
  const key = createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 24);
  return { userDataDir: path.join(config.projectRoot, 'data', 'customer-chrome', `${key}-managed`), profileDirectory: 'Default', managed: true };
}

// Confirmed live: Chrome's own autofill (unrelated to this app's data) had learned a
// stray, wrong phone number from some earlier field fill in one customer's dedicated
// profile, and was later silently re-suggesting it on a brand-new application -- our
// code typed the correct value, but Chrome's own autofill could substitute a REMEMBERED
// one for any field it classifies as "looks like a phone number," independent of what
// this app's own (correctly per-customer-scoped) data says. Disabling autofill removes
// this entire class of risk rather than trying to out-race or detect it after the fact.
// Chrome only reads Preferences at launch, so this only takes effect the NEXT time the
// profile opens -- never while it's the live, already-running browser.
export function disableAutofillPreferences(flags) {
  const file = path.join(flags.userDataDir, flags.profileDirectory, 'Preferences');
  let prefs = {};
  try { prefs = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return; } // first launch hasn't created it yet
  prefs.autofill = { ...prefs.autofill, profile_enabled: false, credit_card_enabled: false, credit_card_fido_auth_enabled: false };
  fs.writeFileSync(file, JSON.stringify(prefs), { mode: 0o600 });
}

export async function setupCustomerChrome(email, action) {
  const flags = customerSetupFlags(email);
  fs.mkdirSync(flags.userDataDir, { recursive: true, mode: 0o700 });
  const session = `setup-${createHash('sha256').update(email).digest('hex').slice(0,24)}`;
  await new Promise((resolve, reject) => {
    const child = fork(new URL('./chromeSetupWorker.js', import.meta.url), [], { stdio: ['ignore','inherit','inherit','ipc'] });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Chrome setup timed out. Close the setup window and try again.')); }, 45000);
    child.once('message', (result) => { clearTimeout(timer); result.error ? reject(new Error(result.error)) : resolve(); });
    child.once('error', (error) => { clearTimeout(timer); reject(error); });
    child.once('exit', (code) => { clearTimeout(timer); if (code) reject(new Error('Chrome setup process failed.')); });
    child.send({ action, email, flags, session });
  });
  if (action === 'verify') {
    fs.writeFileSync(path.join(flags.userDataDir, 'verified.json'), JSON.stringify({ email, verifiedAt: new Date().toISOString() }), { mode: 0o600 });
    // Safe to touch Preferences now: 'verify' always closes the browser before resolving.
    disableAutofillPreferences(flags);
  }
}
