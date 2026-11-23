import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paused-application-queue-'));
process.env.DICE_PROJECT_ROOT = root;
process.env.DICE_DB_PATH = path.join(root, 'test.db');
const workers = [];
const realFork = childProcess.fork;
childProcess.fork = (file) => {
  const child = new EventEmitter();
  child.pid = 100000 + workers.length;
  child.send = (message) => { child.message = message; };
  child.file = path.basename(file.pathname);
  workers.push(child);
  return child;
};
syncBuiltinESMExports();

const runs = await import('../src/models/applyRunModel.js');
const { insertJobLink } = await import('../src/models/jobLinkModel.js');
const { saveJobFields } = await import('../src/models/jobFieldModel.js');
const { saveProfile, listCustomers } = await import('../src/services/profileService.js');
const { customerSetupFlags } = await import('../src/services/chromeProfileService.js');
const { strictProfileReadiness } = await import('../src/services/strictProfileReadiness.js');
const { saveApplicationPassword } = await import('../src/services/applicationPasswordService.js');
const { sweepQueuedRuns, sweepContinuingRuns, stopRun, pauseRun, continueRun } = await import('../src/services/applyRunService.js');

test.after(() => {
  childProcess.fork = realFork;
  syncBuiltinESMExports();
  fs.rmSync(root, { recursive: true, force: true });
});

const email = 'queue-customer@example.test';
const admin = { role: 'admin' };
const greenhouse = 'https://boards.greenhouse.io/example/jobs/123';
const workday = 'https://example.myworkdayjobs.com/en-US/careers/job/456';

function insertWithTab(url, session, status, forEmail = email) {
  const run = runs.insertRun({ job_url: url, email: forEmail, batch_session: session });
  runs.updateRun(run.id, { status, tab_index: 0 });
  return run.id;
}

function seedCustomer(forEmail = email) {
  const { userDataDir } = customerSetupFlags(forEmail);
  fs.mkdirSync(path.join(userDataDir, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(userDataDir, 'verified.json'), JSON.stringify({ email: forEmail }));
  const resume = path.join(root, `resume-${forEmail}.txt`);
  fs.writeFileSync(resume, 'Example resume');
  saveProfile(forEmail, {
    name: 'Queue Customer', first_name: 'Queue', last_name: 'Customer', preferred_name: 'Queue',
    phone: '555-0100', linkedin_url: 'https://www.linkedin.com/in/queue-customer/',
    default_resume: resume, country: 'United States', location: 'Chicago, IL',
    work_eligible: 'Yes', needs_sponsorship: 'No', work_auth: 'United States Citizen',
    current_title: 'Engineer', years_experience: 5, expected_salary: '100000',
    how_did_you_hear: 'Job board', available_to_start: 'Two weeks',
    open_to_relocation: 'No', over_18: 'Yes', non_compete: 'No',
    address_line1: '1 Main St', postal_code: '60601',
    chrome_profile: 'Customer automation',
  });
  const readiness = strictProfileReadiness(listCustomers().find((person) => person.email === forEmail));
  assert.deepEqual(readiness.missing, []);
  saveApplicationPassword(forEmail, 'test-password');
}

test('paused applications release their profile, keep their browser, and resume in turn', async () => {
  seedCustomer();
  insertJobLink({ url: greenhouse });
  insertJobLink({ url: workday });
  saveJobFields(greenhouse, [{ label: 'First Name', role: 'textbox', required: true }]);

  const session = 'stage1-test-session';
  const pausedId = insertWithTab(workday, session, 'needs_input');
  const legacy = runs.insertQueuedRun({ job_url: greenhouse, email });
  const queued = runs.insertQueuedRun({ job_url: workday, email });

  sweepQueuedRuns();
  const legacyWorker = workers.find((worker) => worker.file === 'applyRunWorker.js');
  assert.equal(legacyWorker.message.action, 'launch');
  assert.equal(legacyWorker.message.args[0].id, legacy.id);
  assert.equal(legacyWorker.message.args[4].batchSession, session);
  assert.equal(legacyWorker.message.args[4].isFirst, false);
  assert.equal(runs.getRunById(pausedId).status, 'needs_input');
  assert.equal(runs.getRunById(queued.id).status, 'queued');

  runs.updateRun(pausedId, { status: 'continuing' });
  sweepContinuingRuns();
  assert.equal(runs.getRunById(pausedId).status, 'continuing');
  assert.equal(workers.some((worker) => worker.file === 'automaticApplicationWorker.js'), false);

  runs.updateRun(legacy.id, { status: 'needs_input', tab_index: 1 });
  legacyWorker.emit('exit', 0);
  assert.equal(runs.getRunById(queued.id).status, 'queued');
  sweepContinuingRuns();
  const resumed = workers.find((worker) => worker.file === 'automaticApplicationWorker.js');
  assert.equal(resumed.message.id, pausedId);

  runs.updateRun(pausedId, { status: 'waiting' });
  resumed.emit('exit', 0);
  sweepQueuedRuns();
  const promoted = workers.find((worker) => worker.file === 'stageOneWorker.js');
  assert.equal(promoted.message.reuseSession, true);
  assert.equal(promoted.message.run.batch_session, session);
  assert.equal(runs.getRunById(queued.id), null);

  await stopRun(admin, pausedId);
  assert.equal(runs.getRunById(pausedId).status, 'stopped');
  assert.equal(runs.getRunById(legacy.id).status, 'needs_input');
  assert.equal(runs.getRunById(promoted.message.run.id).status, 'opening');
});

test('pausing an active task frees the queue for the next job, in the same browser session', async () => {
  const pauseEmail = 'pause-customer@example.test';
  seedCustomer(pauseEmail);
  const jobA = 'https://boards.greenhouse.io/pause-example/jobs/1';
  const jobB = 'https://boards.greenhouse.io/pause-example/jobs/2';
  insertJobLink({ url: jobA });
  insertJobLink({ url: jobB });
  saveJobFields(jobA, [{ label: 'First Name', role: 'textbox', required: true }]);
  saveJobFields(jobB, [{ label: 'First Name', role: 'textbox', required: true }]);

  const session = 'pause-test-session';
  const activeId = insertWithTab(jobA, session, 'filling', pauseEmail);
  const queuedB = runs.insertQueuedRun({ job_url: jobB, email: pauseEmail });

  assert.equal(runs.hasBusyRunForEmail(pauseEmail), true, 'an actively filling run should still be busy before it is paused');

  // pauseRun promotes the queue itself (same as stopRun), so by the time it returns the
  // next job is already dispatched -- no separate sweepQueuedRuns() call is needed.
  await pauseRun(admin, activeId);
  assert.equal(runs.getRunById(activeId).status, 'paused');

  const promoted = workers.find((worker) => worker.file === 'applyRunWorker.js' && worker.message.args[0].id === queuedB.id);
  assert.ok(promoted, 'the queued job should start once the active one is paused');
  assert.equal(promoted.message.args[4].batchSession, session, 'the next job should reuse the paused run\'s browser session, not open a separate one');
  assert.equal(promoted.message.args[4].isFirst, false, 'the next job should open a new tab in the existing browser, not a brand-new one');
  assert.equal(runs.getRunById(queuedB.id).status, 'opening');

  // The newly-promoted job reaches a pause point of its own and its worker exits --
  // only then is the shared browser free for the first job to come back.
  runs.updateRun(queuedB.id, { status: 'waiting' });
  promoted.emit('exit', 0);

  await continueRun(admin, activeId);
  assert.equal(runs.getRunById(activeId).status, 'continuing');

  sweepContinuingRuns();
  const resumed = workers.find((worker) => worker.file === 'applyRunWorker.js' && worker.message.action === 'continue' && worker.message.args[0] === activeId);
  assert.ok(resumed, 'the paused job should resume automatically once the browser is free again');
  assert.equal(runs.getRunById(activeId).status, 'filling');
});

test('pauseRun rejects a run that is not in a pausable state', async () => {
  const pauseEmail = 'pause-reject@example.test';
  const stoppedId = insertWithTab(greenhouse, 'reject-session', 'stopped', pauseEmail);
  await assert.rejects(() => pauseRun(admin, stoppedId), /cannot be paused/);
});

test('continueRun rejects a run that is not in a resumable status', async () => {
  const pauseEmail = 'continue-reject@example.test';
  const fillingId = insertWithTab(greenhouse, 'reject-session-2', 'filling', pauseEmail);
  await assert.rejects(() => continueRun(admin, fillingId), /cannot be resumed/);
});

// The "trigger bot" button: any status under "Currently applying" where the bot isn't
// already actively doing something right now is resumable through the exact same mechanism
// as an admin-initiated pause -- sweepContinuingRuns runs the real fill loop against
// whatever's currently on the page either way, so there's no reason to require the run to
// have been paused first.
test('continueRun resumes a run the bot itself stopped on, not only an admin-paused one', async () => {
  const resumeEmail = 'continue-resume@example.test';
  let n = 0;
  for (const status of ['needs_input', 'error', 'needs_signup', 'waiting']) {
    const id = insertWithTab(greenhouse, `resume-session-${n}`, status, `${resumeEmail}-${n}`);
    n += 1;
    await continueRun(admin, id);
    assert.equal(runs.getRunById(id).status, 'continuing', `should resume from '${status}'`);
  }
});

test('continueRun still refuses a run the bot is already actively working on', async () => {
  const resumeEmail = 'continue-reject-active@example.test';
  let n = 0;
  for (const status of ['opening', 'awaiting_auth', 'filling', 'logging_in', 'continuing']) {
    const id = insertWithTab(greenhouse, `reject-active-session-${n}`, status, `${resumeEmail}-${n}`);
    n += 1;
    await assert.rejects(() => continueRun(admin, id), /cannot be resumed/, `should refuse '${status}'`);
  }
});

test('a paused run with nothing queued behind it is simply not busy', async () => {
  const pauseEmail = 'pause-solo@example.test';
  const soloId = insertWithTab(greenhouse, 'solo-session', 'filling', pauseEmail);
  assert.equal(runs.hasBusyRunForEmail(pauseEmail), true);
  await pauseRun(admin, soloId);
  assert.equal(runs.getRunById(soloId).status, 'paused');
  assert.equal(runs.hasBusyRunForEmail(pauseEmail), false, 'a paused run with no queued sibling should not count as busy');
});
