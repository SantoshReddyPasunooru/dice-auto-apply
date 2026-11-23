import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-workflow-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase, getDb } = await import('../src/db/database.js');
const { saveProfile } = await import('../src/services/profileService.js');
const workflowService = await import('../src/services/workflowService.js');

initDatabase();
const owner = saveProfile('owner@example.com', { name: 'Owner' });

test('schema has company workflow tables', () => {
  const families = getDb().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='company_form_families'").get();
  const threads = getDb().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='company_apply_threads'").get();
  assert.ok(families);
  assert.ok(threads);
});

test('company detail lists saved families and a paused thread', () => {
  workflowService.saveFamily({
    companyName: 'Chime',
    label: 'swe-infra',
    fingerprint: 'abc123def456',
    playbookPath: '/tmp/playbook.md',
    stepsPath: '/tmp/steps.json',
  });
  workflowService.saveThread({
    threadId: 'chime:1:1:1',
    companyName: 'Chime',
    jobId: 1,
    profileId: owner.id,
    mode: 'explore',
    status: 'paused',
    errorText: 'This field is required.',
    screenshotPath: '/tmp/err.png',
    playbookPath: '/tmp/playbook.md',
    playbookText: '# Apply\n1. Open the URL\n',
    familyLabel: '',
    jobTitle: 'Software Engineer, Infrastructure',
    jobUrl: 'https://job-boards.greenhouse.io/embed/job_app?for=chime',
  });

  const detail = workflowService.companyDetail('Chime', owner.id);
  assert.equal(detail.company, 'Chime');
  assert.equal(detail.families[0].label, 'swe-infra');
  assert.equal(detail.paused.thread_id, 'chime:1:1:1');
  assert.equal(detail.paused.error_text, 'This field is required.');
  assert.match(detail.paused.playbook_text, /Open the URL/);
  assert.equal(detail.latest.status, 'paused');
  assert.equal(detail.latest.job_title, 'Software Engineer, Infrastructure');
  assert.equal(detail.summary, 'Waiting for you to edit the playbook and press Run.');
  assert.equal(detail.next_action, 'Edit the playbook below, then press Run.');
});

test('saving the playbook and running resumes the same thread', () => {
  const updated = workflowService.savePlaybook('Chime', 'chime:1:1:1', '# Apply\n2. retry submit\n', owner.id);
  assert.match(updated.playbook_text, /retry submit/);
  const resumed = workflowService.resumeThread('Chime', 'chime:1:1:1', owner.id);
  assert.equal(resumed.thread_id, 'chime:1:1:1');
  assert.equal(resumed.status, 'running');
  const detail = workflowService.companyDetail('Chime', owner.id);
  assert.equal(detail.paused, null);
  assert.equal(detail.latest.status, 'running');
  assert.equal(detail.latest.mode, 'explore');
  assert.equal(detail.summary, 'Headed browser should be on the apply page.');
  assert.equal(detail.next_action, 'Open headed if the apply window is not visible, then continue from the playbook.');
  assert.equal(detail.threads.length, 1);
});

test('another company does not see Chime pause state', () => {
  const detail = workflowService.companyDetail('Stripe', owner.id);
  assert.equal(detail.families.length, 0);
  assert.equal(detail.paused, null);
});

test('watched companies include Chime after a paused thread exists', () => {
  assert.ok(workflowService.watchedCompanies(owner.id).includes('Chime'));
});
