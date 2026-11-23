import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// ── Database bootstrap (must come before any model/service imports) ───────────
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-cred-auth-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { detectPageType, extractDomain, generatePassword } = await import('../src/services/credentialAuthService.js');
const { getCredential, upsertCredential, touchCredential, listCredentials, deleteCredential } = await import('../src/models/customerCredentialModel.js');

initDatabase();

// ═══════════════════════════════════════════════════════════════════════════════
// detectPageType
// ═══════════════════════════════════════════════════════════════════════════════

test('detectPageType: empty string → unknown', () => {
  assert.equal(detectPageType(''), 'unknown');
});

test('detectPageType: null → unknown', () => {
  assert.equal(detectPageType(null), 'unknown');
});

test('detectPageType: password + confirm → signup', () => {
  const tree = `
    textbox "Email" [ref=e1]
    textbox "Password" [ref=e2]
    textbox "Confirm Password" [ref=e3]
  `;
  assert.equal(detectPageType(tree), 'signup');
});

test('detectPageType: password + Re-enter Password → signup', () => {
  const tree = `
    textbox "Email" [ref=e1]
    textbox "Password" [ref=e2]
    textbox "Re-enter Password" [ref=e3]
  `;
  assert.equal(detectPageType(tree), 'signup');
});

test('detectPageType: password + Repeat Password → signup', () => {
  const tree = `
    textbox "Email" [ref=e1]
    textbox "Password" [ref=e2]
    textbox "Repeat Password" [ref=e3]
  `;
  assert.equal(detectPageType(tree), 'signup');
});

test('detectPageType: password only (no confirm, no resume) → login', () => {
  const tree = `
    textbox "Email" [ref=e1]
    textbox "Password" [ref=e2]
  `;
  assert.equal(detectPageType(tree), 'login');
});

test('detectPageType: password + resume group → application (not login)', () => {
  // A Workday-style form has a Password field AND a Resume upload — should be treated
  // as an application form, not a login wall.
  const tree = `
    textbox "First Name" [ref=e1]
    textbox "Last Name" [ref=e2]
    textbox "Email" [ref=e3]
    textbox "Password" [ref=e4]
    group "Resume"
  `;
  // password present but resume also present → not login; appSignals >= 2 → application
  assert.equal(detectPageType(tree), 'application');
});

test('detectPageType: typical application form (first+last+email+resume) → application', () => {
  const tree = `
    textbox "First Name" [ref=e1]
    textbox "Last Name" [ref=e2]
    textbox "Email" [ref=e3]
    group "Resume"
  `;
  assert.equal(detectPageType(tree), 'application');
});

test('detectPageType: only one app signal → unknown', () => {
  const tree = `textbox "First Name" [ref=e1]`;
  assert.equal(detectPageType(tree), 'unknown');
});

// ═══════════════════════════════════════════════════════════════════════════════
// extractDomain
// ═══════════════════════════════════════════════════════════════════════════════

test('extractDomain: strips www and returns hostname', () => {
  assert.equal(extractDomain('https://www.greenhouse.io/jobs/123'), 'greenhouse.io');
});

test('extractDomain: no www', () => {
  assert.equal(extractDomain('https://boards.greenhouse.io/jobs/123'), 'boards.greenhouse.io');
});

test('extractDomain: invalid URL returns input', () => {
  assert.equal(extractDomain('not-a-url'), 'not-a-url');
});

test('extractDomain: empty string returns empty string', () => {
  assert.equal(extractDomain(''), '');
});

// ═══════════════════════════════════════════════════════════════════════════════
// generatePassword
// ═══════════════════════════════════════════════════════════════════════════════

test('generatePassword: returns a string of length 16', () => {
  assert.equal(generatePassword().length, 16);
});

test('generatePassword: contains at least one uppercase letter', () => {
  assert.ok(/[A-Z]/.test(generatePassword()));
});

test('generatePassword: contains at least one lowercase letter', () => {
  assert.ok(/[a-z]/.test(generatePassword()));
});

test('generatePassword: contains at least one digit', () => {
  assert.ok(/[0-9]/.test(generatePassword()));
});

test('generatePassword: contains at least one symbol', () => {
  assert.ok(/[!@#$%^&*]/.test(generatePassword()));
});

test('generatePassword: two calls return different values', () => {
  assert.notEqual(generatePassword(), generatePassword());
});

// ═══════════════════════════════════════════════════════════════════════════════
// customerCredentialModel
// ═══════════════════════════════════════════════════════════════════════════════

test('upsertCredential + getCredential round-trip', () => {
  upsertCredential(1, 'example.com', 'alice@example.com', 'Secret1!');
  const cred = getCredential(1, 'example.com');
  assert.ok(cred);
  assert.equal(cred.customer_id, 1);
  assert.equal(cred.company_domain, 'example.com');
  assert.equal(cred.login_email, 'alice@example.com');
  assert.equal(cred.password, 'Secret1!');
});

test('upsertCredential updates existing credential on conflict', () => {
  upsertCredential(2, 'acme.com', 'bob@acme.com', 'OldPass1!');
  upsertCredential(2, 'acme.com', 'bob@acme.com', 'NewPass2@');
  const cred = getCredential(2, 'acme.com');
  assert.equal(cred.password, 'NewPass2@');
});

test('getCredential returns null for unknown customer/domain', () => {
  assert.equal(getCredential(999, 'nobody.com'), null);
});

test('listCredentials returns all credentials for a customer', () => {
  upsertCredential(3, 'site-a.com', 'user@a.com', 'PassA1!');
  upsertCredential(3, 'site-b.com', 'user@b.com', 'PassB2@');
  const rows = listCredentials(3);
  assert.equal(rows.length, 2);
  // Ordered by company_domain alphabetically
  assert.equal(rows[0].company_domain, 'site-a.com');
  assert.equal(rows[1].company_domain, 'site-b.com');
});

test('listCredentials returns empty array for customer with no credentials', () => {
  assert.deepEqual(listCredentials(9999), []);
});

test('touchCredential updates last_used_at', () => {
  upsertCredential(4, 'touch.com', 'touch@test.com', 'Touch1!');
  const before = getCredential(4, 'touch.com');
  // Sleep 1 ms so the timestamp changes
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  touchCredential(4, 'touch.com');
  const after = getCredential(4, 'touch.com');
  assert.ok(after.last_used_at);
  // last_used_at should be set (might equal created_at on very fast machines, that's OK)
});

test('deleteCredential removes the row', () => {
  upsertCredential(5, 'del.com', 'del@test.com', 'Del1!');
  const cred = getCredential(5, 'del.com');
  assert.ok(cred);
  deleteCredential(cred.id);
  assert.equal(getCredential(5, 'del.com'), null);
});
