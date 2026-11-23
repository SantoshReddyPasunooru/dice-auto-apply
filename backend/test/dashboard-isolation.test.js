import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-dashboard-'));
const tmpHome = path.join(tmpRoot, 'home');
fs.mkdirSync(tmpHome, { recursive: true });
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
process.env.HOME = tmpHome;

const { initDatabase } = await import('../src/db/database.js');
const { saveProfile, setupStatus } = await import('../src/services/profileService.js');
const { getConfig } = await import('../src/services/linkedinService.js');
const { statsFor } = await import('../src/services/jobService.js');
const { appendLog, logs } = await import('../src/services/runService.js');
const { profileDir } = await import('../src/lib/files.js');
const { userPaths, loadProfilesFile } = await import('../src/services/dataService.js');
const { insertRun, recentRuns } = await import('../src/models/runModel.js');

initDatabase();

function writeCsv(filePath, header, rows) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const body = [header.join(','), ...rows.map((row) => header.map((key) => row[key] || '').join(','))].join('\n');
  fs.writeFileSync(filePath, `${body}\n`);
}

function seedOwnerData(owner) {
  const diceDir = profileDir(owner.email);
  fs.mkdirSync(diceDir, { recursive: true });
  writeCsv(
    path.join(diceDir, 'applied_jobs.csv'),
    ['timestamp', 'job_title', 'company', 'location', 'job_url', 'status', 'ats'],
    [{
      timestamp: '2026-10-17T12:00:00Z',
      job_title: 'Senior Engineer',
      company: 'Acme',
      location: 'Remote',
      job_url: 'https://example.com/jobs/1',
      status: 'applied',
      ats: 'ats',
    }],
  );
  writeCsv(
    userPaths(owner.profile_uid).recruiters,
    ['email', 'name', 'company', 'title', 'location', 'source', 'last_status', 'last_seen', 'times_contacted'],
    [{
      email: 'recruiter@acme.com',
      name: 'Recruiter One',
      company: 'Acme',
      title: 'Recruiter',
      location: 'Remote',
      source: 'linkedin,gmail_inbox',
      last_status: 'replied',
      last_seen: '2026-10-17T12:30:00Z',
      times_contacted: '2',
    }],
  );
}

test('a new account starts empty', () => {
  const fresh = saveProfile('fresh.user@example.com', { name: 'Fresh User', phone: '555-0101' });

  assert.deepEqual(setupStatus(fresh.email), {
    profile: true,
    resume: false,
    gmail: false,
    email: fresh.email,
  });
  assert.equal(getConfig(fresh.email).keywords, 'gen ai');
  assert.deepEqual(statsFor(fresh.email), {
    dice_applied: 0,
    dice_errors: 0,
    company_applied: 0,
    company_errors: 0,
    recruiters_total: 0,
    recruiters_replied: 0,
    interviews: 0,
  });
});

test('dashboard data stays scoped to one user', () => {
  const owner = saveProfile('owner.user@example.com', { name: 'Owner User', phone: '555-0100' });
  const fresh = saveProfile('fresh.scope@example.com', { name: 'Fresh Scope', phone: '555-0102' });
  seedOwnerData(owner);

  assert.deepEqual(statsFor(owner.email), {
    dice_applied: 1,
    dice_errors: 0,
    company_applied: 0,
    company_errors: 0,
    recruiters_total: 1,
    recruiters_replied: 0,
    interviews: 0,
  });
  assert.deepEqual(statsFor(fresh.email), {
    dice_applied: 0,
    dice_errors: 0,
    company_applied: 0,
    company_errors: 0,
    recruiters_total: 0,
    recruiters_replied: 0,
    interviews: 0,
  });
});

test('every profile gets a distinct uid that is persisted to profiles.json', () => {
  const a = saveProfile('uid.a@example.com', { name: 'A' });
  const b = saveProfile('uid.b@example.com', { name: 'B' });

  assert.match(a.profile_uid, /^[0-9a-f-]{36}$/);
  assert.notEqual(a.profile_uid, b.profile_uid);
  assert.equal(loadProfilesFile()['uid.a@example.com'].profile_uid, a.profile_uid);
  assert.equal(saveProfile('uid.a@example.com', { name: 'A2', profile_uid: 'forged' }).profile_uid, a.profile_uid);
});

test('runs are recorded per profile', () => {
  saveProfile('runner@example.com', { name: 'Runner' });
  insertRun({ feature: 'dice_apply', profileEmail: 'runner@example.com', pid: 1, command: 'x', startedAt: '2026-10-23T00:00:00Z' });

  assert.equal(recentRuns('runner@example.com').length, 1);
  assert.equal(recentRuns('fresh.user@example.com').length, 0);
});

test('live logs are isolated per user', () => {
  appendLog('owner.user@example.com', 'dice_apply', 'owner line');
  appendLog('fresh.scope@example.com', 'dice_apply', 'fresh line');

  assert.equal(logs('owner.user@example.com', 'dice_apply').length, 1);
  assert.equal(logs('fresh.scope@example.com', 'dice_apply').length, 1);
  assert.equal(logs('fresh.scope@example.com', 'dice_apply')[0].line, 'fresh line');
});
