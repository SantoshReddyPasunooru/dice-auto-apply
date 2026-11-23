import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'application-password-test-'));
process.env.DICE_PROJECT_ROOT = root;
const { saveApplicationPassword, getApplicationPassword } = await import('../src/services/applicationPasswordService.js');
test('customer passwords round trip, stay encrypted and remain customer scoped', () => {
  saveApplicationPassword('a@example.com', 'ExampleSecret!123');
  assert.equal(getApplicationPassword('a@example.com'), 'ExampleSecret!123');
  assert.equal(getApplicationPassword('b@example.com'), '');
  const dir = path.join(root, 'data/application-secrets');
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) assert.ok(!fs.readFileSync(path.join(dir, file), 'utf8').includes('ExampleSecret!123'));
});
test('changing default preserves employer password; blank replacement rejected', () => {
  saveApplicationPassword('a@example.com', 'EmployerSecret', 'employer.example');
  saveApplicationPassword('a@example.com', 'Replacement');
  assert.equal(getApplicationPassword('a@example.com', 'employer.example'), 'EmployerSecret');
  assert.throws(() => saveApplicationPassword('a@example.com', ''), /Enter a password/);
  assert.equal(getApplicationPassword('a@example.com'), 'Replacement');
});
