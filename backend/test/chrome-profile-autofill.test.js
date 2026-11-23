import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { disableAutofillPreferences } from '../src/services/chromeProfileService.js';

function flagsIn(root) {
  return { userDataDir: root, profileDirectory: 'Default' };
}

// Confirmed live: Chrome's own autofill (its generic form-history feature, independent
// of this app's own per-customer-scoped data) had learned a stray, wrong phone number
// from some earlier field fill in a customer's dedicated profile, and later silently
// re-suggested it into a brand-new application even though this app's own code typed
// the correct value. Disabling autofill at the browser level removes that whole class
// of risk instead of trying to detect or out-race it after the fact.
test('disableAutofillPreferences turns off profile and payment autofill', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-chrome-prefs-'));
  fs.mkdirSync(path.join(root, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Default', 'Preferences'), JSON.stringify({ profile: { name: 'Your Chrome' } }));
  disableAutofillPreferences(flagsIn(root));
  const prefs = JSON.parse(fs.readFileSync(path.join(root, 'Default', 'Preferences'), 'utf8'));
  assert.equal(prefs.autofill.profile_enabled, false);
  assert.equal(prefs.autofill.credit_card_enabled, false);
  assert.equal(prefs.autofill.credit_card_fido_auth_enabled, false);
  // Unrelated existing preferences must survive untouched.
  assert.equal(prefs.profile.name, 'Your Chrome');
});

test('disableAutofillPreferences preserves other existing autofill sub-keys', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-chrome-prefs-'));
  fs.mkdirSync(path.join(root, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Default', 'Preferences'), JSON.stringify({ autofill: { last_version_deduped: 157 } }));
  disableAutofillPreferences(flagsIn(root));
  const prefs = JSON.parse(fs.readFileSync(path.join(root, 'Default', 'Preferences'), 'utf8'));
  assert.equal(prefs.autofill.last_version_deduped, 157);
  assert.equal(prefs.autofill.profile_enabled, false);
});

test('disableAutofillPreferences does nothing when Chrome has never launched this profile yet', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-chrome-prefs-'));
  assert.doesNotThrow(() => disableAutofillPreferences(flagsIn(root)));
  assert.equal(fs.existsSync(path.join(root, 'Default', 'Preferences')), false);
});
