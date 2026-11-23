import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DICE_PROJECT_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'employer-state-'));
process.env.DICE_DB_PATH = path.join(process.env.DICE_PROJECT_ROOT, 'test.db');
const { accountWasAttempted, reserveAccountCreation } = await import('../src/services/employerAccountState.js');
test('only one creation reservation per customer and employer, independent of job', () => {
  assert.equal(reserveAccountCreation('a@example.com', 'fico.wd1.myworkdayjobs.com'), true);
  assert.equal(reserveAccountCreation('a@example.com', 'fico.wd1.myworkdayjobs.com'), false);
  assert.equal(accountWasAttempted('a@example.com', 'fico.wd1.myworkdayjobs.com'), true);
  assert.equal(reserveAccountCreation('b@example.com', 'fico.wd1.myworkdayjobs.com'), true);
  assert.equal(reserveAccountCreation('a@example.com', 'other.wd1.myworkdayjobs.com'), true);
});
test('verification resend is durably limited to once per customer/employer', async () => {
  const { reserveVerificationResend, getEmployerAccount, markEmployerAccount } = await import('../src/services/employerAccountState.js');
  assert.equal(reserveVerificationResend('a@example.com', 'fico.wd1.myworkdayjobs.com'), true);
  assert.equal(reserveVerificationResend('a@example.com', 'fico.wd1.myworkdayjobs.com'), false);
  markEmployerAccount('a@example.com', 'fico.wd1.myworkdayjobs.com', 'verification_required');
  assert.equal(getEmployerAccount('a@example.com', 'fico.wd1.myworkdayjobs.com').state, 'verification_required');
});
test('explicit signup recovery is limited once across later runs', async () => {
  const { reserveAccountCreationRecovery } = await import('../src/services/employerAccountState.js');
  assert.equal(reserveAccountCreationRecovery('a@example.com', 'fico.wd1.myworkdayjobs.com'), true);
  assert.equal(reserveAccountCreationRecovery('a@example.com', 'fico.wd1.myworkdayjobs.com'), false);
});
