import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-job-links-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { listJobLinks, saveJobLink, saveJobLinks } = await import('../src/services/jobLinkService.js');
const { getJobDescription } = await import('../src/models/jobDescriptionModel.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');

initDatabase();

test('saving a job link persists with no customer email', () => {
  const admin = ensureAdminAccount();
  const saved = saveJobLink(
    { email: admin.email, role: 'admin' },
    { url: 'https://job-boards.greenhouse.io/chime/jobs/123' },
  );
  assert.equal(saved.url, 'https://job-boards.greenhouse.io/chime/jobs/123');
  assert.equal(saved.email, undefined);
  assert.equal(saved.profile_email, undefined);
  assert.ok(!('profile_id' in saved) || saved.profile_id == null);
  assert.equal(saved.already_saved, false);

  const listed = listJobLinks();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].url, saved.url);
  assert.equal(listed[0].profile_email, undefined);
});

test('listing still returns the link after a second read', () => {
  const again = listJobLinks();
  assert.ok(again.some((row) => row.url === 'https://job-boards.greenhouse.io/chime/jobs/123'));
});

test('the same URL is not duplicated', () => {
  const admin = ensureAdminAccount();
  const first = listJobLinks().length;
  const saved = saveJobLink(
    { email: admin.email, role: 'admin' },
    { url: 'https://job-boards.greenhouse.io/chime/jobs/123/' },
  );
  assert.equal(saved.already_saved, true);
  assert.equal(listJobLinks().length, first);
});

test('blank or invalid URLs are rejected in plain English', () => {
  const admin = ensureAdminAccount();
  assert.throws(
    () => saveJobLink({ email: admin.email, role: 'admin' }, { url: '' }),
    /paste a job link/i,
  );
  assert.throws(
    () => saveJobLink({ email: admin.email, role: 'admin' }, { url: 'not a link' }),
    /paste a job link/i,
  );
});

test('non-admin cannot save a job link', () => {
  assert.throws(
    () => saveJobLink(
      { email: 'self@example.com', role: 'user' },
      { url: 'https://jobs.example.com/role' },
    ),
    /admin/i,
  );
});

test('bulk save stores every job regardless of title, deduplicates, and skips invalid entries', () => {
  const admin = ensureAdminAccount();
  const before = listJobLinks().length;
  const result = saveJobLinks({ email: admin.email, role: 'admin' }, {
    jobs: [
      { url: 'https://boards.greenhouse.io/bulkco/jobs/1', title: '', company: 'BulkCo' },
      { url: 'https://boards.greenhouse.io/bulkco/jobs/2', title: 'Totally Unrelated Title', company: 'BulkCo' },
      { url: 'https://boards.greenhouse.io/bulkco/jobs/2', title: 'Duplicate in same request' },
      { url: 'not a link', title: 'Invalid URL skipped' },
    ],
  });
  assert.equal(result.saved, 2);
  assert.equal(result.inserted, 2);
  const urls = listJobLinks().map((row) => row.url);
  assert.ok(urls.includes('https://boards.greenhouse.io/bulkco/jobs/1'));
  assert.ok(urls.includes('https://boards.greenhouse.io/bulkco/jobs/2'));
  assert.equal(listJobLinks().length, before + 2);
});

test('bulk save rejects an empty list and requires admin', () => {
  const admin = ensureAdminAccount();
  assert.throws(() => saveJobLinks({ email: admin.email, role: 'admin' }, { jobs: [] }), /at least one job/i);
  assert.throws(
    () => saveJobLinks({ email: 'self@example.com', role: 'user' }, { jobs: [{ url: 'https://jobs.example.com/x' }] }),
    /admin/i,
  );
});

// Confirmed live: resume optimization needs a saved job description, and for several
// ATS platforms (Paycor, Taleo, SmartRecruiters) a later live page-scrape never
// successfully yields one -- but the job search provider (Apify) already hands back the
// full description with every search result. Capturing it the moment a job is saved
// means optimization has something to work with even for platforms whose own pages
// can't be read later.
test('saving a job link with a description persists it for resume optimization to use later', () => {
  const admin = ensureAdminAccount();
  saveJobLink({ email: admin.email, role: 'admin' }, {
    url: 'https://recruitingbypaycor.com/career/JobIntroduction.action?id=1',
    title: 'Staff Software Engineer',
    description: 'We are looking for a Staff Software Engineer with React and Node experience.',
  });
  const posting = getJobDescription('https://recruitingbypaycor.com/career/JobIntroduction.action?id=1');
  assert.equal(posting.title, 'Staff Software Engineer');
  assert.match(posting.description, /React and Node/);
});

test('saving a job link with no description does not touch job_descriptions', () => {
  const admin = ensureAdminAccount();
  saveJobLink({ email: admin.email, role: 'admin' }, { url: 'https://jobs.example.com/no-description' });
  assert.equal(getJobDescription('https://jobs.example.com/no-description'), null);
});

test('bulk save also captures each job\'s own description', () => {
  const admin = ensureAdminAccount();
  saveJobLinks({ email: admin.email, role: 'admin' }, {
    jobs: [
      { url: 'https://phh.tbe.taleo.net/phh01/ats/careers/requisition.jsp?rid=1', title: 'Software Engineer', description: 'Taleo job description text.' },
      { url: 'https://jobs.smartrecruiters.com/ELITEBRAIN/1', title: 'GPU Engineer', description: 'SmartRecruiters job description text.' },
      { url: 'https://jobs.example.com/no-jd-here', title: 'No description job' },
    ],
  });
  assert.match(getJobDescription('https://phh.tbe.taleo.net/phh01/ats/careers/requisition.jsp?rid=1').description, /Taleo job description/);
  assert.match(getJobDescription('https://jobs.smartrecruiters.com/ELITEBRAIN/1').description, /SmartRecruiters job description/);
  assert.equal(getJobDescription('https://jobs.example.com/no-jd-here'), null);
});

test('re-saving an already-saved job backfills a description it did not have before', () => {
  const admin = ensureAdminAccount();
  saveJobLink({ email: admin.email, role: 'admin' }, { url: 'https://jobs.example.com/backfill-me', title: 'Backfill Job' });
  assert.equal(getJobDescription('https://jobs.example.com/backfill-me'), null);
  const saved = saveJobLink({ email: admin.email, role: 'admin' }, {
    url: 'https://jobs.example.com/backfill-me', title: 'Backfill Job', description: 'Now we have a description.',
  });
  assert.equal(saved.already_saved, true);
  assert.match(getJobDescription('https://jobs.example.com/backfill-me').description, /Now we have a description/);
});

test('newer saved jobs are listed first', () => {
  const admin = ensureAdminAccount();
  saveJobLink({ email: admin.email, role: 'admin' }, { url: 'https://jobs.example.com/older' });
  saveJobLink({ email: admin.email, role: 'admin' }, { url: 'https://jobs.example.com/newer' });
  const urls = listJobLinks().map((row) => row.url);
  assert.ok(urls.indexOf('https://jobs.example.com/newer') < urls.indexOf('https://jobs.example.com/older'));
});
