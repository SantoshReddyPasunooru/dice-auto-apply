import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMonitorAnalysis } from '../src/services/stageOneMonitor.js';
test('monitor permits only classified steps and bounded recovery', () => {
  assert.deepEqual(parseMonitorAnalysis('{"step":"job","action":"open_signin"}'), { step: 'job', action: 'open_signin' });
  assert.deepEqual(parseMonitorAnalysis('{"step":"signup","action":"submit"}'), { step: 'signup', action: 'observe' });
  assert.throws(() => parseMonitorAnalysis('{"step":"execute_code"}'), /Unrecognized/);
});
test('foreground form and error evidence override background job classification', async () => {
  const { reconcileMonitorStep } = await import('../src/services/stageOneMonitor.js');
  assert.equal(reconcileMonitorStep('job', { passwords: 1 }), 'signin');
  assert.equal(reconcileMonitorStep('job', { passwords: 2 }), 'signup');
  assert.equal(reconcileMonitorStep('job', { credentialError: true, passwords: 1 }), 'error');
  assert.equal(reconcileMonitorStep('signin', { verification: true }), 'email_verification');
  assert.equal(reconcileMonitorStep('signed_in', {}), 'unknown');
  assert.equal(reconcileMonitorStep('application', { entryActions: ['apply_manually'], navigationActions: ['next_page'] }), 'job');
});
test('model advice cannot introduce actions absent from browser controls', async () => {
  const { parseActionAdvice } = await import('../src/services/stageOneMonitor.js');
  const advice = parseActionAdvice('{"question":"How should we sign in?","explanation":"Google and email are available.","options":["google","submit_application","email","google"]}', ['google','email','recheck']);
  assert.equal(advice.question, 'How should we sign in?');
  assert.deepEqual(advice.options,['google','email','recheck']);
});
