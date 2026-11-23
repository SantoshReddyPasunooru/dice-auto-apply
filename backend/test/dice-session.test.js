import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-session-'));
const tmpHome = path.join(tmpRoot, 'home');
fs.mkdirSync(tmpHome, { recursive: true });
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
process.env.HOME = tmpHome;

const { initDatabase } = await import('../src/db/database.js');
const { saveProfile } = await import('../src/services/profileService.js');
const { diceSessionFor } = await import('../src/services/jobService.js');
const { insertRun, finishRun } = await import('../src/models/runModel.js');
const { profileDir } = await import('../src/lib/files.js');

initDatabase();

function writeApplications(email, entries) {
  const dir = profileDir(email);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'dice_applications.jsonl'),
    `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
  );
}

test('a user with no Dice runs gets an empty session', () => {
  const fresh = saveProfile('session.fresh@example.com', { name: 'Fresh' });
  assert.deepEqual(diceSessionFor(fresh.email), {
    running: false,
    started_at: null,
    ended_at: null,
    applied: 0,
    jobs: [],
  });
});

test('the latest apply run defines the session window', () => {
  const owner = saveProfile('session.owner@example.com', { name: 'Owner' });
  const earlier = insertRun({ feature: 'dice_apply', profileEmail: owner.email, pid: 1, command: 'python -m automation.dice.main --profile x', startedAt: '2026-10-23T14:00:00.000Z' });
  finishRun(earlier, 'finished', '2026-10-23T14:30:00.000Z');
  const latest = insertRun({ feature: 'dice_apply', profileEmail: owner.email, pid: 2, command: 'python -m automation.dice.main --profile x', startedAt: '2026-10-23T15:00:00.000Z' });
  finishRun(latest, 'finished', '2026-10-23T16:00:00.000Z');
  const login = insertRun({ feature: 'dice_apply', profileEmail: owner.email, pid: 3, command: 'python -m automation.dice.main --login --profile x', startedAt: '2026-10-23T17:00:00.000Z' });
  finishRun(login, 'finished', '2026-10-23T17:05:00.000Z');

  writeApplications(owner.email, [
    { applied_at: '2026-10-23T09:10:00-05:00', company: 'Old Co', role: 'Earlier run job' },
    { applied_at: '2026-10-23T10:05:00-05:00', company: 'Acme', role: 'AI Engineer', location: 'Austin, TX, US', work_type: 'Hybrid', recruiter_email: 'hr@acme.com', email_sent: true },
    { applied_at: '2026-10-23T10:40:00-05:00', company: 'Beta', role: 'ML Engineer', location: 'Remote', work_type: 'Remote', recruiter_email: '', email_sent: false },
  ]);

  const session = diceSessionFor(owner.email);
  assert.equal(session.running, false);
  assert.equal(session.started_at, '2026-10-23T15:00:00.000Z');
  assert.equal(session.ended_at, '2026-10-23T16:00:00.000Z');
  assert.equal(session.applied, 2);
  assert.deepEqual(session.jobs.map((job) => job.company), ['Beta', 'Acme']);
  assert.deepEqual(session.jobs[1], {
    company: 'Acme',
    role: 'AI Engineer',
    location: 'Austin, TX, US',
    work_type: 'Hybrid',
    applied_at: '2026-10-23T10:05:00-05:00',
    recruiter_email: 'hr@acme.com',
    email_sent: true,
    job_url: '',
  });

  const other = saveProfile('session.other@example.com', { name: 'Other' });
  assert.equal(diceSessionFor(other.email).applied, 0);
});
