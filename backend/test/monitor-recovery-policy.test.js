import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorRecoveryDecision as decide } from '../src/services/monitorRecoveryPolicy.js';
const run = { status: 'error', error: 'Unknown page timed out' };
test('resumes actionable screenshot states only when worker is idle', () => {
  for (const step of ['job','signin','signup','email_verification']) assert.equal(decide({run,observation:{step},busy:false}), 'resume');
  assert.equal(decide({run,observation:{step:'signin'},busy:true}), 'observe');
});
test('rejected credentials require changed password, not repeated screenshot retries', () => {
  const rejected = { status: 'error', error: 'Employer rejected the password. No automatic retry.' };
  assert.equal(decide({run:rejected,observation:{step:'signin'},passwordChanged:false}), 'needs_password');
  assert.equal(decide({run:rejected,observation:{step:'signin'},passwordChanged:true}), 'resume');
  assert.equal(decide({run:rejected,observation:{step:'error'},passwordChanged:true}), 'resume');
});
test('stopped tasks and security challenges never trigger recovery', () => {
  assert.equal(decide({run:{status:'stopped'},observation:{step:'signin'}}), 'observe');
  assert.equal(decide({run,observation:{step:'security_check'}}), 'needs_attention');
});
test('credential-error screenshot triggers Gmail recovery for pending account', () => {
  const pending = { status: 'error', error: 'Employer rejected the password' };
  assert.equal(decide({run:pending,observation:{step:'error'},accountState:'verification_required'}), 'create_account_recovery');
  assert.equal(decide({run:pending,observation:{step:'signin'},accountState:'creation_requested'}), 'verify_account');
  assert.equal(decide({run:pending,observation:{step:'error'},accountState:'signed_in'}), 'create_account_recovery');
});
