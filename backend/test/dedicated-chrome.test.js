import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DICE_PROJECT_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'dedicated-chrome-test-'));
const { profileFlags, prepareCustomerChrome, customerSetupFlags } = await import('../src/services/chromeProfileService.js');
test('original profiles are rejected even with a verified managed directory', () => {
  const flags = customerSetupFlags('a@example.com');
  fs.mkdirSync(path.join(flags.userDataDir, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(flags.userDataDir, 'verified.json'), JSON.stringify({ email: 'a@example.com' }));
  for (const profile of ['Default', 'Profile 7', null]) assert.throws(() => profileFlags(profile, 'a@example.com'), /dedicated Chrome setup is required/);
  assert.equal(profileFlags('Customer automation', 'a@example.com').managed, true);
});
test('unverified customer and another customer directory cannot be used', () => {
  assert.throws(() => profileFlags('Customer automation', 'b@example.com'), /setup is required/);
  assert.throws(() => prepareCustomerChrome({ ...customerSetupFlags('b@example.com') }, 'a@example.com'), /Only this customer/);
});
