import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-recruiters-'));
process.env.DICE_PROJECT_ROOT = repository;
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { createProfile } = await import('../src/services/profileService.js');
const { extract } = await import('../src/services/recruiterExtractionService.js');

initDatabase();
const profile = createProfile({ name: 'Recruiter Fixture Customer', email: `recruiter-fixture.${Date.now()}-${process.pid}@example.test` });

test('dashboard recruiter route is empty and profile-scoped before inbox sync', async () => {
  const result = await extract({ role: 'admin', email: 'admin@example.test' }, profile.email);
  assert.equal(result.profile_id, profile.profile_uid);
  assert.deepEqual(result.records, []);
  assert.equal(result.messages_scanned, 0);
});
