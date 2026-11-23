import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-gmail-inbox-'));
process.env.DICE_PROJECT_ROOT = repository;
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
process.env.HOME = tmpRoot;

const { initDatabase } = await import('../src/db/database.js');
const { createProfile } = await import('../src/services/profileService.js');
const { review, sync } = await import('../src/services/gmailInboxService.js');

initDatabase();
const suffix = `${Date.now()}-${process.pid}`;
const first = createProfile({ name: 'First Customer', email: `first.inbox.${suffix}@example.test` });
const second = createProfile({ name: 'Second Customer', email: `second.inbox.${suffix}@example.test` });
const admin = { role: 'admin', email: 'admin@example.test' };

test('live dashboard bridge returns separately scoped empty timelines', async () => {
  const a = await review(admin, first.email);
  const b = await review(admin, second.email);
  assert.equal(a.profile_id, first.profile_uid);
  assert.equal(b.profile_id, second.profile_uid);
  assert.notEqual(a.profile_id, b.profile_id);
  assert.deepEqual(a.conversations, []);
  assert.equal(a.sync.status, 'never_synced');
});

test('a customer cannot read another customer timeline', async () => {
  await assert.rejects(review({ role: 'user', email: first.email }, second.email), /own profile/i);
  const own = await review({ role: 'user', email: first.email }, first.email);
  assert.equal(own.profile_id, first.profile_uid);
});

test('sync requires a connected account before starting Python Gmail access', async () => {
  await assert.rejects(sync(admin, first.email), /Reconnect this Gmail account/i);
});
