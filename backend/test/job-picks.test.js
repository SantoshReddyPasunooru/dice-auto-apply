import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-job-picks-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
const resumePath = path.join(tmpRoot, 'resume.docx');
fs.writeFileSync(resumePath, 'resume');

const { initDatabase } = await import('../src/db/database.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { getJobGaps, getJobPicks, readJobFields, saveJobPicks } = await import('../src/services/jobPickService.js');
const { createProfile, saveProfile, listCustomers } = await import('../src/services/profileService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');
const { getDb } = await import('../src/db/database.js');

initDatabase();

function completePassport(overrides = {}) {
  return {
    phone: '704-726-8793',
    linkedin_url: 'https://www.linkedin.com/in/example/',
    default_resume: resumePath,
    country: 'United States',
    location: 'Charlotte, NC, United States',
    work_eligible: 'Yes',
    needs_sponsorship: true,
    work_auth: 'OPT / STEM OPT',
    current_title: 'Software Engineer',
    years_experience: 4,
    expected_salary: '160000',
    how_did_you_hear: 'LinkedIn',
    available_to_start: 'Immediately',
    open_to_relocation: true,
    over_18: 'Yes',
    non_compete: 'No',
    preferred_name: 'Ready',
    ...overrides,
  };
}

function commonQuestions() {
  return [
    { label: 'First Name', role: 'textbox', required: true },
    { label: 'Email', role: 'textbox', required: true },
    { label: 'Resume/CV', role: 'upload', required: true },
    { label: 'Why do you want to work here', role: 'textbox', required: true },
  ];
}

const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };
const jobA = saveJobLink(adminUser, { url: 'https://jobs.example.com/role-a' });
const jobB = saveJobLink(adminUser, { url: 'https://jobs.example.com/role-b' });
const readyMaya = saveProfile('maya.pick@example.com', completePassport({
  name: 'Maya Chen',
  email: 'maya.pick@example.com',
  preferred_name: 'Maya',
}));
const readyOmar = saveProfile('omar.pick@example.com', completePassport({
  name: 'Omar Ali',
  email: 'omar.pick@example.com',
  preferred_name: 'Omar',
}));
createProfile({ name: 'Incomplete Pat', email: 'pat.pick@example.com' });

test('without stored questions the picker shows customers immediately, no read required', () => {
  const freshJob = saveJobLink(adminUser, { url: 'https://jobs.example.com/role-fresh' });
  const snapshot = getJobPicks(adminUser, freshJob.url);
  assert.equal(snapshot.needs_check, false);
  assert.equal(snapshot.started, false);
  assert.ok(snapshot.customers.length > 0);
  assert.deepEqual(snapshot.questions, []);
});

test('stored questions are reused without a second open', () => {
  let opens = 0;
  const readForm = () => {
    opens += 1;
    return {
      questions: commonQuestions(),
      title: 'Role A',
      description: 'Python ranking systems and ads targeting on AWS production.',
    };
  };
  readJobFields(adminUser, { url: jobA.url }, { readForm });
  readJobFields(adminUser, { url: jobA.url }, { readForm });
  assert.equal(opens, 1);
  const again = getJobPicks(adminUser, jobA.url);
  assert.equal(again.needs_check, false);
  assert.ok(again.questions.length >= 3);
});

test('missing job description does not block the picker when questions are stored', () => {
  const jobJd = saveJobLink(adminUser, { url: 'https://jobs.example.com/role-missing-jd' });
  let opens = 0;
  readJobFields(adminUser, { url: jobJd.url }, {
    readForm: () => {
      opens += 1;
      return commonQuestions();
    },
  });
  const snapshot = getJobPicks(adminUser, jobJd.url);
  assert.equal(snapshot.needs_check, false);
  assert.ok(snapshot.customers.length >= 1);
  readJobFields(adminUser, { url: jobJd.url }, {
    readForm: () => {
      opens += 1;
      return commonQuestions();
    },
  });
  assert.equal(opens, 1);
});

test('check this job again opens Chrome even if questions are stored', () => {
  let opens = 0;
  readJobFields(adminUser, { url: jobA.url, force: true }, {
    readForm: () => {
      opens += 1;
      return commonQuestions();
    },
  });
  assert.equal(opens, 1);
});

test('listing customers for the picker hides admin', () => {
  const snapshot = getJobPicks(adminUser, jobA.url);
  const emails = snapshot.customers.map((row) => row.email);
  assert.ok(!emails.includes(admin.email));
  assert.ok(listCustomers().every((row) => row.email !== admin.email));
});

test('eligibility uses this job’s questions, not a generic passport stamp', () => {
  readJobFields(adminUser, { url: jobA.url }, { readForm: () => commonQuestions() });
  const snapshot = getJobPicks(adminUser, jobA.url);
  const pat = snapshot.customers.find((row) => row.email === 'pat.pick@example.com');
  const maya = snapshot.customers.find((row) => row.email === readyMaya.email);
  assert.equal(pat.eligible, false);
  assert.match(pat.passport.label, /complete profile/i);
  assert.equal(maya.eligible, true);
  assert.throws(
    () => saveJobPicks(adminUser, { url: jobA.url, emails: ['pat.pick@example.com'] }),
    /not ready|complete profile/i,
  );
});

test('a leftover essay does not block eligibility', () => {
  const snapshot = getJobPicks(adminUser, jobA.url);
  const maya = snapshot.customers.find((row) => row.email === readyMaya.email);
  assert.equal(maya.eligible, true);
});

test('a mapped passport field counts even when the ATS wording differs', () => {
  const jobNc = saveJobLink(adminUser, { url: 'https://jobs.example.com/role-nc' });
  readJobFields(adminUser, { url: jobNc.url }, {
    readForm: () => [
      { label: 'First Name', role: 'textbox', required: true },
      { label: 'Email', role: 'textbox', required: true },
      { label: 'Resume/CV', role: 'upload', required: true },
      { label: 'Are you currently subject to any agreement with a former employer/third party (such as a non-solicitation or non-compete agreement)?', role: 'combobox', required: true },
    ],
  });
  const snapshot = getJobPicks(adminUser, jobNc.url);
  const maya = snapshot.customers.find((row) => row.email === readyMaya.email);
  assert.equal(maya.eligible, true);
});

test('optional EEO does not block eligibility', () => {
  const jobEeo = saveJobLink(adminUser, { url: 'https://jobs.example.com/role-eeo' });
  readJobFields(adminUser, { url: jobEeo.url }, {
    readForm: () => [
      { label: 'First Name', role: 'textbox', required: true },
      { label: 'Email', role: 'textbox', required: true },
      { label: 'Resume/CV', role: 'upload', required: true },
      { label: 'I identify my gender as', role: 'combobox', required: true },
    ],
  });
  const snapshot = getJobPicks(adminUser, jobEeo.url);
  const maya = snapshot.customers.find((row) => row.email === readyMaya.email);
  assert.equal(maya.eligible, true);
});

test('unmatched required questions block until a saved answer exists', () => {
  const jobD = saveJobLink(adminUser, { url: 'https://jobs.example.com/role-d' });
  readJobFields(adminUser, { url: jobD.url }, {
    readForm: () => [
      { label: 'First Name', role: 'textbox', required: true },
      { label: 'Email', role: 'textbox', required: true },
      { label: 'Resume/CV', role: 'upload', required: true },
      { label: 'Do you acknowledge this is a hybrid role?', role: 'combobox', required: true, options: ['Yes', 'No'] },
    ],
  });
  const before = getJobGaps(adminUser, { url: jobD.url, email: readyMaya.email });
  assert.equal(before.eligible, false);
  assert.ok(before.missing.some((row) => /hybrid/i.test(row.label)));

  saveProfile(readyMaya.email, {
    ...completePassport({
      name: 'Maya Chen',
      email: readyMaya.email,
      preferred_name: 'Maya',
    }),
    job_answers: [{ label: 'Do you acknowledge this is a hybrid role?', value: 'Yes' }],
  });

  const after = getJobGaps(adminUser, { url: jobD.url, email: readyMaya.email });
  assert.equal(after.eligible, true);
  assert.equal(after.missing.length, 0);
  assert.equal(getJobPicks(adminUser, jobD.url).customers.find((row) => row.email === readyMaya.email).eligible, true);
});

test('gaps for this job list only this customer’s missing questions', () => {
  readJobFields(adminUser, { url: jobA.url }, { readForm: () => commonQuestions() });
  const gaps = getJobGaps(adminUser, { url: jobA.url, email: 'pat.pick@example.com' });
  assert.equal(gaps.eligible, false);
  assert.ok(gaps.missing.some((row) => /resume/i.test(row.label)));
  assert.ok(!gaps.missing.some((row) => /why do you want/i.test(row.label)));
  assert.throws(
    () => getJobGaps(adminUser, { url: jobA.url, email: admin.email }),
    /not in the list/i,
  );
});

test('a customer without a resume shows ineligible, but can still be picked -- starting is what actually blocks them', () => {
  saveProfile('noresume.pick@example.com', completePassport({
    name: 'No Resume',
    email: 'noresume.pick@example.com',
    default_resume: '',
  }));
  const snapshot = getJobPicks(adminUser, jobA.url);
  const person = snapshot.customers.find((row) => row.email === 'noresume.pick@example.com');
  assert.equal(person.eligible, false);
  // Picking no longer re-checks this job's specific questions -- that gap
  // (and the baseline profile gaps behind it) surfaces at start time instead
  // (requireCompleteProfile, exercised in applyRunService's own tests).
  assert.doesNotThrow(() => saveJobPicks(adminUser, { url: jobA.url, emails: ['noresume.pick@example.com'] }));
});

test('saving a completed profile makes them eligible on re-compare without opening Chrome', () => {
  createProfile({ name: 'Lea Kim', email: 'lea.pick@example.com' });
  assert.equal(
    getJobPicks(adminUser, jobA.url).customers.find((row) => row.email === 'lea.pick@example.com').eligible,
    false,
  );

  saveProfile('lea.pick@example.com', completePassport({
    name: 'Lea Kim',
    email: 'lea.pick@example.com',
    preferred_name: 'Lea',
  }));

  assert.equal(
    getJobPicks(adminUser, jobA.url).customers.find((row) => row.email === 'lea.pick@example.com').eligible,
    true,
  );
});

test('a second job can mark a complete profile ineligible if it asks something still missing', () => {
  readJobFields(adminUser, { url: jobB.url }, {
    readForm: () => [
      { label: 'First Name', role: 'textbox', required: true },
      { label: 'GitHub URL', role: 'textbox', required: true },
    ],
  });
  const snapshot = getJobPicks(adminUser, jobB.url);
  const maya = snapshot.customers.find((row) => row.email === readyMaya.email);
  assert.equal(maya.eligible, false);
  assert.equal(snapshot.picked_count, 0);
});

test('picks persist per job URL with no apply start', () => {
  const saved = saveJobPicks(adminUser, {
    url: jobA.url,
    emails: [readyMaya.email, readyOmar.email],
  });
  assert.equal(saved.started, false);
  assert.equal(saved.applied, undefined);
  assert.equal(saved.picked_count, 2);
  assert.ok(saved.customers.find((row) => row.email === readyMaya.email).picked);
  assert.ok(saved.customers.find((row) => row.email === readyOmar.email).picked);

  const again = getJobPicks(adminUser, jobA.url);
  assert.equal(again.picked_count, 2);
  assert.equal(again.job.profile_email, undefined);

  const jobRows = getDb().prepare('SELECT COUNT(*) AS n FROM jobs').get();
  assert.equal(jobRows.n, 0);
});

test('a second job does not inherit the first job’s picks', () => {
  const snapshot = getJobPicks(adminUser, jobB.url);
  assert.equal(snapshot.picked_count, 0);
  assert.ok(snapshot.customers.every((row) => !row.picked));
});

test('blank or unknown job is rejected in plain English', () => {
  assert.throws(() => getJobPicks(adminUser, ''), /pick a job first/i);
  assert.throws(() => getJobPicks(adminUser, 'https://jobs.example.com/missing'), /pick a job first/i);
});

test('a failed Chrome read stays in plain English, and does not block the picker either', () => {
  const jobC = saveJobLink(adminUser, { url: 'https://jobs.example.com/role-c' });
  assert.throws(
    () => readJobFields(adminUser, { url: jobC.url }, { readForm: () => [] }),
    /could not read this job/i,
  );
  // A failed "Check this job" doesn't persist anything -- the picker still
  // shows customers on the next load, same as a job that was never checked.
  const snapshot = getJobPicks(adminUser, jobC.url);
  assert.equal(snapshot.needs_check, false);
  assert.equal(snapshot.started, false);
  assert.ok(snapshot.customers.length > 0);
});

test('a job gated behind a login or signup wall is treated like Workday, not a failed read', () => {
  const jobGated = saveJobLink(adminUser, { url: 'https://careers.examplecoxyz.com/role-gated' });
  const snapshot = readJobFields(adminUser, { url: jobGated.url }, {
    readForm: () => ({ questions: [], title: 'Gated Role', description: '', gated: 'signup' }),
  });
  assert.equal(snapshot.needs_check, false);
  assert.deepEqual(snapshot.questions, []);
  // Reusable on a later read without re-opening Chrome, same as stored questions.
  const reused = readJobFields(adminUser, { url: jobGated.url }, {
    readForm: () => { throw new Error('should not re-open for a reused gated job'); },
  });
  assert.equal(reused.needs_check, false);
  // Picking customers doesn't require job-specific questions here -- it
  // shouldn't reject on "not ready" the way it would for a normal job with
  // real unanswered questions; the apply run's own signup/login handling
  // takes over from here. (Not asserting on picked_count/eligible: those
  // also depend on chrome_profile readiness, unrelated to this behavior.)
  assert.doesNotThrow(() => saveJobPicks(adminUser, { url: jobGated.url, emails: [readyMaya.email] }));
});

test('non-admin cannot pick customers or read a job', () => {
  const user = { email: 'self@example.com', role: 'user' };
  assert.throws(
    () => saveJobPicks(user, { url: jobA.url, emails: [readyMaya.email] }),
    /admin/i,
  );
  assert.throws(
    () => readJobFields(user, { url: jobA.url }, { readForm: () => commonQuestions() }),
    /admin/i,
  );
});
