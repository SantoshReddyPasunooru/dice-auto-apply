import test from 'node:test';
import assert from 'node:assert/strict';
import { employerSigninLoop } from '../src/services/employerSigninLoop.js';
test('Workday security interstitial pauses before looking for sign-in controls', async () => {
  const page = { locator: () => ({ innerText: async () => 'Security Check\n\nSupport ID: test' }) };
  const result = await employerSigninLoop(page, { email: 'a@example.com', singleStep: true });
  assert.equal(result.state, 'awaiting_auth');
  assert.match(result.message, /Workday security check/);
});
test('rejected credentials pause immediately without clicking or retrying', async () => {
  const result = await employerSigninLoop({ locator: () => ({ innerText: async () => 'You may have entered the wrong email address or password or your account might be locked.' }) }, { email: 'a@example.com', password: 'secret' });
  assert.equal(result.state, 'awaiting_auth');
  assert.match(result.message, /No automatic retry/);
});
test('email verification requests Gmail handling', async () => {
  const result = await employerSigninLoop({ locator: () => ({ innerText: async () => 'Check your email' }) }, { email: 'a@example.com' });
  assert.equal(result.state, 'needs_email');
  assert.match(result.message, /activation email/);
});
test('checks account accuracy confirmation and clicks Create Account once', async () => {
  const actions = [];
  let created = false;
  let checked = false;
  function locator(count, extra = {}) {
    const item = { count: async () => count, filter() { return this; }, or() { return this; }, ...extra };
    return item;
  }
  const page = {
    waitForTimeout: async () => {},
    getByText: () => locator(0),
    getByRole: (role, options) => {
      if (role === 'checkbox') return locator(1, { check: async () => { checked = true; actions.push('confirm'); } });
      if (role === 'button' && String(options.name).includes('create account')) return locator(1, { click: async () => { created = true; actions.push('create'); } });
      return locator(0);
    },
    locator: (selector) => {
      if (selector === 'body') return { innerText: async () => created ? 'Check your email' : 'Create Account' };
      if (selector.includes('password')) return locator(2, { nth: () => ({ fill: async () => actions.push('password') }) });
      if (selector.includes('email')) return locator(1, { fill: async () => actions.push('email') });
      if (selector.includes('checkbox')) return locator(checked ? 0 : 1);
      return locator(0);
    },
  };
  const result = await employerSigninLoop(page, { email: 'a@example.com', password: 'test', allowSignup: true, signupAuthorized: true });
  assert.deepEqual(actions, ['email', 'password', 'password', 'confirm', 'create']);
  assert.equal(result.state, 'needs_email');
  assert.match(result.message, /activation email/);
});
test('Workday verify-account warning triggers Gmail rather than sign-up', async () => {
  const result = await employerSigninLoop({ locator: () => ({ innerText: async () => 'Verify your account before you sign in or request a verification email. Resend Account Verification' }) }, { email: 'a@example.com', observeOnly: true });
  assert.equal(result.state, 'needs_email');
});
test('existing account notice routes to sign-in without attempting creation', async () => {
  const result = await employerSigninLoop({ locator: () => ({ innerText: async () => 'Account already exists' }) }, { email: 'a@example.com' });
  assert.equal(result.state, 'account_exists');
});
test('rejected sign-in can request one signup fallback only when creation is allowed', async () => {
  const page = { locator: () => ({ innerText: async () => 'You may have entered the wrong email address or password or your account might be locked.' }) };
  const first = await employerSigninLoop(page, { email: 'a@example.com', allowSignup: true });
  assert.equal(first.state, 'signup_fallback');
  const known = await employerSigninLoop(page, { email: 'a@example.com', allowSignup: false });
  assert.equal(known.state, 'awaiting_auth');
  assert.match(known.message, /duplicate sign-up is blocked/);
});
