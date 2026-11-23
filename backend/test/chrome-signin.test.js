import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCustomerSignin } from '../src/services/chromeSigninService.js';
test('accepts only matching executed identity result', () => {
  verifyCustomerSignin(() => ({ status: 0, stdout: '### Result\n{"verified":true,"email":"customer@example.com"}\n### Ran Playwright code\n...' }), 'session', 'customer@example.com');
});
for (const stdout of ['### Ran Playwright code\nreturn { verified: true, email: "customer@example.com" }', '### Result\n{"verified":true,"email":"other@example.com"}', '### Error\nSign-in required']) {
  test(`rejects unverified identity: ${stdout.slice(0,30)}`, () => {
    assert.throws(() => verifyCustomerSignin(() => ({ status: 0, stdout }), 'session', 'customer@example.com'), /Sign-in required/);
  });
}
