import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyEmployerEmail } from '../src/services/gmailEmployerVerification.js';
test('uses the same context and restores employer tab when Gmail needs login', async () => {
  let restored = false;
  let query = '';
  const gmail = { goto: async (url) => { query = url; }, url: () => 'https://accounts.google.com/signin' };
  const page = { context: () => ({ pages: () => [], newPage: async () => gmail }), bringToFront: async () => { restored = true; } };
  const result = await verifyEmployerEmail(page, { email: 'customer@example.com', jobUrl: 'https://employer.myworkdayjobs.com/job', startedAt: Date.now() });
  assert.equal(result.verified, false);
  assert.match(query, /mail.google.com/);
  assert.ok(restored);
});
