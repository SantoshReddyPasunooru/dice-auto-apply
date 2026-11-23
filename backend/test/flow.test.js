import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

fs.writeFileSync('/tmp/owner.docx', 'resume');
fs.writeFileSync('/tmp/other.docx', 'resume');
fs.writeFileSync('/tmp/empty.docx', 'resume');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-flow-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase, getDb } = await import('../src/db/database.js');
const { saveProfile } = await import('../src/services/profileService.js');
const { registerUser } = await import('../src/services/authService.js');
const flowService = await import('../src/services/flowService.js');
const { forgetLiveSession, getLiveSession, rememberLiveSession } = await import('../src/services/formReplay.js');
const { snapshotFormPage } = await import('../src/services/playwrightCli.js');
const { replaceJobs } = await import('../src/models/jobModel.js');

initDatabase();
const owner = saveProfile('owner@example.com', {
  name: 'Owner User',
  phone: '555-0100',
  linkedin_url: 'https://www.linkedin.com/in/owner/',
  default_resume: '/tmp/owner.docx',
});
const other = saveProfile('other@example.com', {
  name: 'Other User',
  phone: '555-0101',
  linkedin_url: 'https://www.linkedin.com/in/other/',
  default_resume: '/tmp/other.docx',
});
const incomplete = saveProfile('empty@example.com', { name: 'Empty User', phone: '555-0102' });
registerUser({ email: 'owner@example.com', password: 'secret', profileId: owner.id });
registerUser({ email: 'admin@example.com', password: 'secret', profileId: owner.id });
getDb().prepare("UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'").run();

replaceJobs('company', 'owner@example.com', [{
  timestamp: '2026-10-25T10:00:00Z',
  job_title: 'Software Engineer, Infrastructure',
  company: 'Chime',
  location: 'Remote',
  job_url: 'https://job-boards.greenhouse.io/embed/job_app?for=chime&token=8616359002',
  status: 'found',
  ats: 'greenhouse',
}]);

const JOB_URL = 'https://job-boards.greenhouse.io/embed/job_app?for=chime&token=8616359002';

function completePassport(overrides = {}) {
  return {
    name: 'Santosh Reddy',
    phone: '704-726-8793',
    linkedin_url: 'https://www.linkedin.com/in/santoshreddyp/',
    default_resume: '/tmp/owner.docx',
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
    preferred_name: 'Santosh',
    ...overrides,
  };
}

function startTeacher(overrides = {}) {
  const opened = [];
  const recorded = [];
  const filled = [];
  const started = flowService.startApply({
    role: overrides.role || 'owner',
    profileId: overrides.profileId || owner.id,
    profileEmail: overrides.profileEmail || 'owner@example.com',
    body: {
      job_url: JOB_URL,
      job_title: 'Software Engineer, Infrastructure',
      profile_ids: overrides.profile_ids,
      teacher_profile_id: overrides.teacher_profile_id,
      replay_profile_ids: overrides.replay_profile_ids,
    },
    openPage: (url, opts) => {
      opened.push({ url, session: opts.session });
      return { ok: true, headed: true, url };
    },
    recordPage: (opts) => {
      recorded.push(opts);
      return { ok: true };
    },
    fillPage: (input) => {
      filled.push(input);
      throw new Error('teacher start must not auto-fill');
    },
    discoverPage: () => {
      throw new Error('teacher start must not discover-and-fill');
    },
  });
  return { started, opened, recorded, filled };
}

function confirmApply() {
  const calls = [];
  const applyForm = async (opts) => {
    calls.push(opts);
    opts.onProgress?.({ turn: 1, last_command: `fill ${opts.playbook?.slice(0, 40) || 'form'}` });
    if (/Resume\/CV[^\n]*-\s+attach\s+-\s*$/im.test(opts.playbook || '')) {
      return {
        confirmed: false,
        remaining: [{ label: 'Resume/CV', field: 'default_resume', key: 'profile.default_resume' }],
      };
    }
    return { confirmed: true, ok: true };
  };
  return { applyForm, calls };
}

test('user snapshot only lists their own profile and starts at the job step', () => {
  const detail = flowService.snapshot({
    role: 'owner',
    profileId: owner.id,
    profileEmail: 'owner@example.com',
  });
  assert.equal(detail.can_select_profiles, false);
  assert.equal(detail.profiles.length, 1);
  assert.equal(detail.profiles[0].email, 'owner@example.com');
  assert.equal(detail.nodes.job, 'current');
  assert.ok(detail.jobs.some((job) => job.company === 'Chime'));
});

test('admin snapshot lists every profile with full details', () => {
  const detail = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
  });
  assert.equal(detail.can_select_profiles, true);
  const otherRow = detail.profiles.find((row) => row.email === 'other@example.com');
  assert.ok(otherRow);
  assert.equal(otherRow.phone, '555-0101');
  assert.equal(otherRow.linkedin_url, 'https://www.linkedin.com/in/other/');
  assert.equal(otherRow.default_resume, '/tmp/other.docx');
});

test('starting a job opens headed Playwright, starts recording, and does not auto-fill', () => {
  const { started, opened, recorded, filled } = startTeacher();
  assert.equal(started.company, 'Chime');
  assert.equal(started.latest.current_step, 'record');
  assert.equal(started.nodes.job, 'done');
  assert.equal(started.nodes.record, 'current');
  assert.equal(started.latest.status, 'recording');
  assert.equal(started.latest.playbook_text || '', '');
  assert.equal(opened.length, 1);
  assert.equal(opened[0].url, JOB_URL);
  assert.ok(opened[0].session);
  assert.equal(recorded[0].session, opened[0].session);
  assert.equal(recorded[0].resume, '/tmp/owner.docx');
  const metaPath = started.latest.playbook_path.replace(/playbook\.md$/, 'meta.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  assert.equal(meta.teacher_resume, '/tmp/owner.docx');
  assert.equal(meta.fill_stage, 'open');
  assert.equal(meta.teacher_fill_done, false);
  assert.equal(started.fill_progress.stage, 'open');
  assert.equal(started.fill_progress.stages[0].id, 'open');
  assert.equal(started.fill_progress.stages[0].state, 'current');
  assert.equal(started.fill_progress.stages[1].state, 'idle');
  assert.equal(started.fill_progress.stages[5].state, 'idle');
  assert.deepEqual(filled, []);
});

test('pick resume from Finder attaches the chosen file to the recording session', () => {
  const { started } = startTeacher();
  const picked = path.join(os.tmpdir(), 'finder-owner.docx');
  fs.writeFileSync(picked, 'resume');
  const uploads = [];
  const result = flowService.pickResume({
    role: 'owner',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    chooseFile: () => picked,
    pageState: () => ({ body: '', snapshot: '' }),
    attachFile: (opts) => {
      uploads.push(opts);
      return { ok: true, resume: opts.resume, filename: path.basename(opts.resume) };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.filename, 'finder-owner.docx');
  assert.equal(uploads[0].session, started.latest.thread_id);
  assert.equal(uploads[0].resume, picked);
});

test('Finder picker can return a path without attaching during HITL', () => {
  const { started } = startTeacher();
  const picked = path.join(os.tmpdir(), 'finder-hitl.docx');
  fs.writeFileSync(picked, 'resume');
  const result = flowService.pickResume({
    role: 'owner',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, attach: false },
    chooseFile: () => picked,
    attachFile: () => {
      throw new Error('should not attach');
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.resume, picked);
  assert.equal(result.filename, 'finder-hitl.docx');
});

test('cancelled Finder picker does not attach a resume', () => {
  const { started } = startTeacher();
  assert.throws(
    () => flowService.pickResume({
    role: 'owner',
    profileId: owner.id,
      body: { thread_id: started.latest.thread_id },
      chooseFile: () => '',
      attachFile: () => {
        throw new Error('should not attach');
      },
    }),
    /cancelled/i,
  );
});

test('stop recording writes a templated playbook and does not keep teacher values', async () => {
  const { started } = startTeacher();
  const result = await flowService.stopRecording({
    role: 'owner',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: [
        "await page.getByLabel('First Name').fill('Owner');",
        "await page.getByLabel('Email').fill('owner@example.com');",
        "await page.getByLabel('Resume/CV').setInputFiles('/tmp/owner.docx');",
      ].join('\n'),
    }),
    pageState: () => ({
      url: 'https://job-boards.greenhouse.io/chime/confirmation',
      title: 'Thank you for applying',
      body: 'Application received',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- textbox "Email" [ref=e2]: owner@example.com',
        '- textbox "How did you hear about this job?" [ref=e3]: LinkedIn',
        '- generic [ref=e4]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  assert.match(result.latest.playbook_text, /\{\{profile.first_name\}\}/);
  assert.match(result.latest.playbook_text, /\{\{profile.email\}\}/);
  assert.match(result.latest.playbook_text, /How did you hear about this job\?.*\{\{profile.how_did_you_hear\}\}/);
  assert.equal(result.latest.playbook_text.includes('Owner User'), false);
  assert.equal(result.latest.playbook_text.includes('owner@example.com'), false);
  assert.ok(fs.existsSync(result.latest.playbook_path));
  assert.match(result.latest.playbook_path, /workflows\/chime\/jobs\//);
  assert.equal(result.latest.status, 'applied');
  assert.equal(result.latest.current_step, 'playbook');
  assert.equal(result.confirmed, true);
});

test('stop on confirmation still writes fields from the saved form snapshot', async () => {
  const { started } = startTeacher();
  const storePath = started.latest.playbook_path;
  const metaPath = storePath.replace(/playbook\.md$/, 'meta.json');
  fs.mkdirSync(path.dirname(metaPath), { recursive: true });
  fs.writeFileSync(metaPath, JSON.stringify({
    form_snapshot: [
      '- heading "Software Engineer, Financial Platform" [level=1] [ref=e1]',
      '- generic [ref=e2]: First Name*',
      '- textbox "First Name" [ref=e3]',
      '- generic [ref=e4]: Email*',
      '- textbox "Email" [ref=e5]',
      '- generic [ref=e6]: Resume/CV*',
      '- button "Submit application" [ref=e7]',
    ].join('\n'),
  }));
  const result = await flowService.stopRecording({
    role: 'owner',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({ stdout: '' }),
    pageState: () => ({
      url: 'https://job-boards.greenhouse.io/chime/confirmation',
      title: 'Thank you for applying',
      body: 'Application received',
      snapshot: '- heading "Thank you" [level=1]',
    }),
    replayOthers: () => [],
  });
  assert.match(result.latest.playbook_text, /First Name\*?\s+- fill - \{\{profile.first_name\}\}/);
  assert.match(result.latest.playbook_text, /Email\*?\s+- fill - \{\{profile.email\}\}/);
  assert.match(result.latest.playbook_text, /playwright-cli open/);
});

test('replay binds complete profiles and pauses HITL for missing fields', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    profile_ids: [owner.id, other.id, incomplete.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: [
        "await page.getByLabel('First Name').fill('Owner');",
        "await page.getByLabel('Email').fill('owner@example.com');",
        "await page.getByLabel('Resume/CV').setInputFiles('/tmp/owner.docx');",
      ].join('\n'),
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- textbox "Email" [ref=e2]: owner@example.com',
        '- generic [ref=e3]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  const { applyForm, calls } = confirmApply();
  const result = await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    applyForm,
  });
  const emails = result.results.map((row) => row.email);
  assert.ok(emails.includes('other@example.com'));
  assert.ok(emails.includes('empty@example.com'));
  const otherRow = result.results.find((row) => row.email === 'other@example.com');
  const emptyRow = result.results.find((row) => row.email === 'empty@example.com');
  assert.equal(otherRow.status, 'applied');
  assert.match(otherRow.playbook, /Other/);
  assert.match(otherRow.playbook, /other@example.com/);
  assert.equal(emptyRow.status, 'paused');
  assert.equal(emptyRow.current_step, 'resume');
  assert.equal(result.latest.current_step, 'resume');
  assert.equal(result.latest.status, 'paused');
  assert.equal(result.nodes.resume, 'current');
  const attached = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    applicantId: owner.id,
  }).resume;
  assert.equal(attached.email, 'empty@example.com');
  assert.equal(calls.length, 1);
  assert.ok(calls.some((row) => /other@example.com/.test(row.playbook)));
});

test('replay without wait returns running so the UI can show live progress', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    profile_ids: [owner.id, other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: [
        "await page.getByLabel('First Name').fill('Owner');",
        "await page.getByLabel('Email').fill('owner@example.com');",
        "await page.getByLabel('Resume/CV').setInputFiles('/tmp/owner.docx');",
      ].join('\n'),
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- textbox "Email" [ref=e2]: owner@example.com',
        '- generic [ref=e3]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  let releaseApply;
  const blockApply = new Promise((resolve) => { releaseApply = resolve; });
  const result = await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    wait: false,
    applyForm: async () => {
      await blockApply;
      return { confirmed: true, ok: true };
    },
  });
  assert.equal(result.latest.status, 'running');
  assert.equal(result.latest.current_step, 'replay');
  assert.equal(result.nodes.replay, 'current');
  const running = result.results.find((row) => row.email === 'other@example.com');
  assert.equal(running.status, 'running');
  assert.equal(running.progress.turn, 0);
  releaseApply();
  const finished = await result.finished;
  assert.equal(finished.results.find((row) => row.email === 'other@example.com').status, 'applied');
});

test('background replay failure leaves HITL instead of staying on starting', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- generic [ref=e3]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  const result = await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    wait: false,
    applyForm: async () => {
      throw new Error('Headed Chrome did not start');
    },
  });
  assert.equal(result.latest.status, 'running');
  const finished = await result.finished;
  assert.equal(finished.latest.status, 'paused');
  assert.equal(finished.latest.current_step, 'hitl');
  assert.equal(finished.results[0].status, 'paused');
  assert.match(finished.results[0].error, /Headed Chrome did not start/);
});

test('snapshot unsticks a replay that died while still starting', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- generic [ref=e3]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  const metaPath = chimeMetaPath();
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  fs.writeFileSync(metaPath, JSON.stringify({
    ...meta,
    replay_results: [{
      email: 'other@example.com',
      profile_id: other.id,
      status: 'running',
      progress: { turn: 0, last_command: 'starting' },
    }],
  }));
  getDb().prepare("UPDATE company_apply_threads SET status = 'running', current_step = 'replay' WHERE thread_id = ?")
    .run(started.latest.thread_id);
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    applicantId: owner.id,
  });
  assert.equal(viewed.latest.status, 'paused');
  assert.equal(viewed.latest.current_step, 'hitl');
  assert.equal(viewed.hitl?.status, 'paused');
  assert.match(String(viewed.latest.error_text || ''), /did not start|stopped/i);
});

test('HITL resume rejects leftover playbook placeholders instead of saving them', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    profile_ids: [owner.id, incomplete.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: [
        "await page.getByLabel('First Name').fill('Owner');",
        "await page.getByLabel('Email').fill('owner@example.com');",
        "await page.getByLabel('Resume/CV').setInputFiles('/tmp/owner.docx');",
      ].join('\n'),
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- textbox "Email" [ref=e2]: owner@example.com',
        '- generic [ref=e3]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    applyForm: confirmApply().applyForm,
  });
  await assert.rejects(() => flowService.resumeHitl({
    role: 'admin',
    profileId: owner.id,
    body: {
      thread_id: started.latest.thread_id,
      answers: [
        { key: 'profile.default_resume', value: '{{profile.default_resume}}' },
        { key: 'How did you hear about this job?', value: '{{hitl}}' },
      ],
    },
    applyForm: async () => ({ confirmed: true, ok: true }),
  }), /Answer every missing question/);
});

test('HITL answers for a missing field resume that profile and continue replay', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    profile_ids: [owner.id, incomplete.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: [
        "await page.getByLabel('First Name').fill('Owner');",
        "await page.getByLabel('Email').fill('owner@example.com');",
        "await page.getByLabel('Resume/CV').setInputFiles('/tmp/owner.docx');",
      ].join('\n'),
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- textbox "Email" [ref=e2]: owner@example.com',
        '- generic [ref=e3]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    applyForm: confirmApply().applyForm,
  });
  const { applyForm, calls } = confirmApply();
  const result = await flowService.continueResume({
    role: 'admin',
    profileId: owner.id,
    body: {
      thread_id: started.latest.thread_id,
      profile_id: incomplete.id,
      resume: '/tmp/empty.docx',
    },
    applyForm,
  });
  const emptyRow = result.results.find((row) => row.email === 'empty@example.com');
  assert.equal(emptyRow.status, 'applied');
  assert.match(emptyRow.playbook, /\/tmp\/empty.docx/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headed, true);
  assert.match(calls[0].playbook, /\/tmp\/empty.docx/);
  assert.equal(result.latest.current_step, 'done');
});

test('continue resume fills remaining required questions then pauses for human review', async () => {
  const resume = writeDocx('Santosh Reddy · Charlotte, NC, United States · Software Engineer');
  const applicant = saveProfile('remaining@example.com', {
    name: 'Santosh Reddy',
    phone: '704-726-8793',
    gender: 'Male',
    needs_sponsorship: true,
    work_auth: 'OPT / STEM OPT',
    work_eligible: 'Yes',
    over_18: 'Yes',
    location: 'Charlotte, NC, United States',
  });
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    profile_ids: [owner.id, applicant.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: [
        "await page.getByLabel('First Name').fill('Owner');",
        "await page.getByLabel('Resume/CV').setInputFiles('/tmp/owner.docx');",
      ].join('\n'),
    }),
    pageState: () => ({
      url: JOB_URL,
      title: 'Apply',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- generic [ref=e2]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    applyForm: async () => ({
      confirmed: false,
      remaining: [{ label: 'Resume/CV', field: 'default_resume', key: 'profile.default_resume' }],
    }),
  });
  const calls = [];
  const remaining = [
    { label: 'Country', field: 'country', options: ['United States', 'Canada'] },
    { label: 'Are you Hispanic/Latino?', options: ['Yes', 'No', 'Decline to self-identify'] },
    { label: 'Are you eligible to work in the country for which this role is located?', options: ['Yes', 'No'] },
    { label: 'Will you require Commvault to sponsor a work visa?', field: 'needs_sponsorship', options: ['Yes', 'No'] },
    { label: 'Are you at least 18 years or older?', options: ['Yes', 'No'] },
    { label: 'Gender', field: 'gender', options: ['Male', 'Female', 'Decline to self-identify'] },
    { label: 'Veteran Status', field: 'veteran_status', options: ['I am not a protected veteran', 'Decline to self-identify'] },
    { label: 'Location (City)', field: 'location' },
  ];
  const result = await flowService.continueResume({
    role: 'admin',
    profileId: owner.id,
    body: {
      thread_id: started.latest.thread_id,
      profile_id: applicant.id,
      resume,
    },
    applyForm: async (opts) => {
      calls.push(opts);
      return { confirmed: false, remaining };
    },
    chat: async () => ({ message: { content: '{}' } }),
  });
  const paused = result.results.find((row) => row.email === 'remaining@example.com');
  assert.equal(paused.status, 'paused');
  assert.equal(paused.current_step, 'hitl');
  assert.ok(calls.length >= 1);
  assert.equal(calls[0].probe, true);
  assert.equal(calls[0].submit, false);
  const byLabel = Object.fromEntries((paused.questions || []).map((row) => [row.label, row.value]));
  assert.equal(byLabel.Country, 'United States');
  assert.equal(byLabel['Are you Hispanic/Latino?'], 'Decline to self-identify');
  assert.equal(byLabel['Are you eligible to work in the country for which this role is located?'], 'Yes');
  assert.equal(byLabel['Will you require Commvault to sponsor a work visa?'], 'Yes');
  assert.equal(byLabel['Are you at least 18 years or older?'], 'Yes');
  assert.equal(byLabel.Gender, 'Male');
  assert.equal(byLabel['Veteran Status'], 'I am not a protected veteran');
  assert.match(byLabel['Location (City)'] || '', /Charlotte/);
  assert.match(String(paused.error || result.latest.error_text || ''), /Review/i);
  assert.equal(result.latest.current_step, 'hitl');
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
  });
  assert.equal(viewed.fill_progress.stage, 'finish');
  assert.equal(viewed.fill_progress.stages.at(-1).state, 'current');
});

test('unanswered job questions after recording pause HITL', async () => {
  const { started } = startTeacher();
  const result = await flowService.stopRecording({
    role: 'owner',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://job-boards.greenhouse.io/embed/job_app?for=chime',
      title: 'Apply',
      body: 'First Name',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- generic [ref=e0]: First Name*',
        '- textbox "Have you previously worked for this organization?" [ref=e3]',
        '- generic [ref=e2]: Have you previously worked for this organization?*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  assert.equal(result.latest.status, 'paused');
  assert.equal(result.latest.current_step, 'hitl');
  assert.equal(result.nodes.hitl, 'current');
  assert.ok(result.questions.some((row) => /previously worked/i.test(row.label)));
});

test('teacher stop proposes resume answers and pauses for review', async () => {
  const resume = writeDocx('Santosh Reddy · Austin, Texas, United States · Software Engineer');
  const teacher = saveProfile('teacher-rag@example.com', {
    name: 'Teacher Rag',
    phone: '555-0188',
    default_resume: resume,
  });
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const result = await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Teacher');",
    }),
    pageState: () => ({
      url: 'https://job-boards.greenhouse.io/embed/job_app?for=chime',
      title: 'Apply',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Teacher',
        '- combobox "Location (City)" [ref=e2]',
        '- combobox "How did you hear about this job?" [ref=e3]',
        '- generic [ref=e4]: Location (City)*',
        '- generic [ref=e5]: How did you hear about this job?*',
      ].join('\n'),
    }),
    replayOthers: () => [],
    chat: async () => ({ message: { content: '{}' } }),
  });
  const leftover = result.questions.find((row) => /hear about/i.test(row.label));
  assert.equal(result.latest.status, 'paused');
  assert.equal(result.latest.current_step, 'hitl');
  assert.equal(result.questions.some((row) => /location/i.test(row.label)), false);
  assert.ok(leftover);
  assert.equal(leftover.value, '');
  const saved = (await import('../src/models/profileModel.js')).getProfileById(teacher.id);
  assert.equal(saved.location, 'Austin, Texas, United States');
});

test('recording snapshot fills the teacher form from profile and resume', async () => {
  const resume = writeDocx('Santosh Reddy · Austin, Texas, United States · Software Engineer');
  const teacher = saveProfile('teacher-fill@example.com', completePassport({
    name: 'Teacher Fill',
    phone: '555-0177',
    email: 'teacher-fill@example.com',
    default_resume: resume,
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const filled = [];
  const prefilled = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true, filled: ['First Name', 'Location (City)'] };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- textbox "First Name" [ref=e1]',
        '- textbox "Last Name" [ref=e2]',
        '- textbox "Email" [ref=e3]',
        '- textbox "Phone" [ref=e4]',
        '- combobox "Country" [ref=e5]',
        '- combobox "Location (City)" [ref=e6]',
        '- generic [ref=e7]: First Name*',
        '- generic [ref=e8]: Location (City)*',
      ].join('\n'),
    }),
  });
  await prefilled.fill_pending;
  assert.equal(filled.length, 1);
  assert.equal(filled[0].session, started.latest.thread_id);
  assert.match(filled[0].playbook, /First Name.*Teacher/);
  assert.match(filled[0].playbook, /555-0177/);
  assert.match(filled[0].playbook, /Charlotte, NC, United States/);
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({ url: JOB_URL, snapshot: '- textbox "First Name" [ref=e1]: Teacher' }),
  });
  assert.equal(viewed.fill_progress.stage, 'finish');
  assert.equal(viewed.fill_progress.stages.at(-1).state, 'current');
  assert.equal(viewed.fill_progress.stages[2].label, 'Fill from resume / profile');
});

test('teacher snapshot writes a playbook, fills leftover with LLM, and fills the live form once', async () => {
  const resume = writeDocx('Santosh Reddy · Charlotte, NC, United States · Software Engineer');
  const teacher = saveProfile('teacher-playbook@example.com', completePassport({
    name: 'Santosh Reddy',
    phone: '704-726-8793',
    email: 'teacher-playbook@example.com',
    linkedin_url: 'https://www.linkedin.com/in/santoshreddyp/',
    location: 'Charlotte, NC, United States',
    default_resume: resume,
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const filled = [];
  const probed = [];
  const prompts = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts.playbook);
      return { ok: true, filled: ['First Name', 'Email'] };
    },
    probePage: () => {
      probed.push(true);
      return { remaining: [] };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
        '- generic [ref=e2]: Email*',
        '- textbox "Email" [ref=e3]',
        '- generic [ref=e4]: How did you hear about this job?*',
        '- textbox "How did you hear about this job?" [ref=e5]',
        '- generic [ref=e6]: What are your base salary expectations?*',
        '- textbox "What are your base salary expectations?" [ref=e7]',
        '- generic [ref=e8]: Resume/CV*',
        '- generic [ref=e9]: Have you previously worked for this organization?*',
        '- textbox "Have you previously worked for this organization?" [ref=e10]',
        '- generic [ref=e11]: Why do you want to work at Chime?*',
        '- textbox "Why do you want to work at Chime?" [ref=e12]',
      ].join('\n'),
    }),
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return {
        message: {
          content: JSON.stringify({
            'Have you previously worked for this organization?': { value: 'No', confidence: 0.91 },
            'What are your base salary expectations?': { value: '999999', confidence: 0.2 },
            'Why do you want to work at Chime?': { value: 'Because', confidence: 0.99 },
          }),
        },
      };
    },
  });
  await viewed.fill_pending;
  assert.equal(probed.length, 0);
  assert.equal(filled.length, 1);
  assert.match(filled[0], /First Name/);
  assert.match(filled[0], /Santosh|profile\.first_name/);
  assert.match(filled[0], /How did you hear about this job\?.*LinkedIn/);
  assert.match(filled[0], /160000/);
  assert.doesNotMatch(filled[0], /999999/);
  assert.ok(prompts.length);
  assert.doesNotMatch(prompts[0], /First Name/);
  assert.doesNotMatch(prompts[0], /How did you hear about this job/);
  assert.doesNotMatch(prompts[0], /Why do you want to work at Chime/);
  assert.match(prompts[0], /Have you previously worked for this organization/);
  const playbook = fs.readFileSync(started.latest.playbook_path, 'utf8');
  assert.match(playbook, /First Name - fill - \{\{profile\.first_name\}\}/);
  assert.match(playbook, /How did you hear about this job\? - fill - \{\{profile\.how_did_you_hear\}\}/);
  assert.match(playbook, /Why do you want to work at Chime\? - fill - \{\{hitl\}\}/);
  const done = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({ url: JOB_URL, snapshot: '- textbox "First Name" [ref=e1]: Santosh' }),
  });
  assert.equal(done.fill_progress.stage, 'finish');
  assert.equal(done.fill_progress.stages.at(-1).state, 'current');
  const { answersFor } = await import('../src/models/applicationAnswerModel.js');
  assert.equal(answersFor(teacher.id)['How did you hear about this job?'], 'LinkedIn');
  assert.equal(answersFor(teacher.id)['Have you previously worked for this organization?'], 'No');
});

test('saved answers are reused on the next job and on replay for another profile', async () => {
  const resume = writeDocx('Santosh Reddy · Austin, Texas, United States · Software Engineer');
  const teacher = saveProfile('teacher-memory@example.com', completePassport({
    name: 'Santosh Reddy',
    phone: '704-726-8793',
    email: 'teacher-memory@example.com',
    default_resume: resume,
  }));
  const otherProfile = saveProfile('replay-memory@example.com', {
    name: 'Other Replay',
    phone: '555-0199',
    email: 'replay-memory@example.com',
    default_resume: '/tmp/other.docx',
  });
  const { upsertAnswer, answersFor } = await import('../src/models/applicationAnswerModel.js');
  upsertAnswer({
    profileId: otherProfile.id,
    label: 'How did you hear about this job?',
    value: 'Referral',
    source: 'human',
  });
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [otherProfile.id],
  });
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: () => ({ ok: true, filled: ['First Name'] }),
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
        '- generic [ref=e2]: How did you hear about this job?*',
        '- textbox "How did you hear about this job?" [ref=e3]',
      ].join('\n'),
    }),
    chat: async () => ({
      message: { content: JSON.stringify({ 'How did you hear about this job?': { value: 'LinkedIn', confidence: 0.9 } }) },
    }),
  });
  await viewed.fill_pending;
  assert.equal(answersFor(teacher.id)['How did you hear about this job?'], 'LinkedIn');
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({ code: '' }),
    pageState: () => ({
      url: JOB_URL,
      title: 'Apply',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Santosh',
        '- textbox "How did you hear about this job?" [ref=e3]: LinkedIn',
        '- generic [ref=e0]: First Name*',
        '- generic [ref=e2]: How did you hear about this job?*',
      ].join('\n'),
    }),
    replayOthers: () => [],
    chat: async () => ({ message: { content: '{}' } }),
  });
  const replayed = await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    applyForm: async ({ playbook, submit }) => {
      assert.equal(submit, false);
      assert.match(playbook, /Other/);
      assert.match(playbook, /Referral/);
      return { ok: true, confirmed: false, filled: ['First Name'] };
    },
  });
  const row = replayed.results.find((item) => item.email === 'replay-memory@example.com');
  assert.ok(row);
  assert.match(row.playbook, /Referral/);
});

test('fill progress marks open, playbook, profile, LLM, live fill, then wait', () => {
  const idle = flowService.fillProgress({}, {});
  assert.deepEqual(idle.stages.map((row) => row.id), ['open', 'playbook', 'profile', 'llm', 'live', 'finish']);
  assert.equal(idle.stages.every((row) => row.state === 'idle'), true);
  const recording = flowService.fillProgress({}, { status: 'recording' });
  assert.equal(recording.stage, 'open');
  assert.equal(recording.stages[0].state, 'current');
  const llm = flowService.fillProgress({ fill_stage: 'llm', fill_detail: 'Filling remaining questions' });
  assert.equal(llm.stage, 'llm');
  assert.equal(llm.detail, 'Filling remaining questions');
  assert.equal(llm.stages[0].state, 'done');
  assert.equal(llm.stages[2].state, 'done');
  assert.equal(llm.stages[3].state, 'current');
  assert.equal(llm.stages[4].state, 'idle');
  const leftover = flowService.fillProgress({}, { status: 'applied', current_step: 'hitl' });
  assert.equal(leftover.stage, 'finish');
  assert.equal(leftover.stages.at(-1).state, 'current');
  assert.match(leftover.detail, /Waiting for you|watching/i);
  const finished = startTeacher();
  const metaPath = finished.started.latest.playbook_path.replace(/playbook\.md$/, 'meta.json');
  fs.writeFileSync(metaPath, JSON.stringify({
    ...JSON.parse(fs.readFileSync(metaPath, 'utf8')),
    fill_stage: 'finish',
    teacher_fill_done: true,
  }));
  const nextJob = startTeacher();
  assert.equal(nextJob.started.fill_progress.stage, 'open');
  assert.equal(nextJob.started.fill_progress.stages[0].state, 'current');
  assert.equal(nextJob.started.fill_progress.stages[5].state, 'idle');
  assert.equal(JSON.parse(fs.readFileSync(metaPath, 'utf8')).teacher_fill_done, false);
});

test('node states follow job → record → playbook → replay → done', () => {
  const recording = flowService.nodeStates({
    status: 'recording',
    mode: 'record',
    current_step: 'record',
  });
  assert.equal(recording.job, 'done');
  assert.equal(recording.record, 'current');
  assert.equal(recording.playbook, 'idle');
  const playbook = flowService.nodeStates({
    status: 'applied',
    mode: 'record',
    current_step: 'playbook',
    playbook_text: '# Apply',
  });
  assert.equal(playbook.record, 'done');
  assert.equal(playbook.playbook, 'current');
  const replay = flowService.nodeStates({
    status: 'running',
    mode: 'replay',
    current_step: 'replay',
  });
  assert.equal(replay.playbook, 'done');
  assert.equal(replay.replay, 'current');
  const attached = flowService.nodeStates({
    status: 'paused',
    mode: 'replay',
    current_step: 'resume',
  });
  assert.equal(attached.replay, 'done');
  assert.equal(attached.resume, 'current');
  const hitl = flowService.nodeStates({
    status: 'paused',
    mode: 'replay',
    current_step: 'hitl',
  });
  assert.equal(hitl.resume, 'done');
  assert.equal(hitl.hitl, 'current');
  const failed = flowService.nodeStates({
    status: 'failed',
    mode: 'replay',
    current_step: 'replay',
  });
  assert.equal(failed.replay, 'blocked');
  const done = flowService.nodeStates({
    status: 'applied',
    mode: 'replay',
    current_step: 'done',
  });
  assert.equal(done.replay, 'done');
  assert.equal(done.done, 'current');
});

test('admin start records one teacher and replay uses checked profile ids', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [],
  });
  assert.equal(started.latest.profile_id, owner.id);
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: [
        "await page.getByLabel('First Name').fill('Owner');",
        "await page.getByLabel('Email').fill('owner@example.com');",
        "await page.getByLabel('Resume/CV').setInputFiles('/tmp/owner.docx');",
      ].join('\n'),
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- textbox "First Name" [ref=e1]: Owner',
        '- textbox "Email" [ref=e2]: owner@example.com',
        '- generic [ref=e3]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  const result = await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    applyForm: async () => ({ confirmed: true, ok: true }),
  });
  assert.deepEqual(result.results.map((row) => row.email), ['other@example.com']);
  assert.equal(result.results[0].status, 'applied');
});

test('replay fill error pauses HITL instead of blocking the run', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: '- textbox "First Name" [ref=e1]: Owner',
    }),
    replayOthers: () => [],
  });
  const result = await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    applyForm: async () => {
      throw new Error('Could not attach Resume/CV from /tmp/Org Exp');
    },
  });
  assert.equal(result.results[0].status, 'paused');
  assert.equal(result.latest.status, 'paused');
  assert.equal(result.latest.current_step, 'hitl');
  assert.equal(result.nodes.hitl, 'current');
  assert.equal(result.nodes.replay, 'done');
  assert.match(result.results[0].error, /Resume\/CV/);
  assert.equal(result.results[0].error.includes('Confirmation was not seen'), false);
  assert.equal(result.hitl.questions[0].key, 'profile.default_resume');
  assert.match(result.hitl.questions[0].error, /Resume\/CV/);
});

async function pauseCountryHitl() {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- combobox "Country" [expanded] [ref=e150]',
        '  - option "United States of America" [ref=e1]',
        '- textbox "First Name" [ref=e1]: Owner',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    applyForm: async () => {
      throw new Error('Could not select Country (wanted select -; options United States of America | Canada)');
    },
  });
  return started;
}

function chimeMetaPath() {
  const hash = createHash('sha256').update(JOB_URL).digest('hex').slice(0, 12);
  return path.join(tmpRoot, 'data', 'workflows', 'chime', 'jobs', hash, 'meta.json');
}

test('HITL open headed focuses the existing form and does not open a blank page', async () => {
  const started = await pauseCountryHitl();
  const opened = [];
  const page = { bringToFront: async () => { page.focused = true; } };
  rememberLiveSession(`chime:url:${other.id}`, { page });
  const result = await flowService.openApply({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    openPage: (url) => {
      opened.push(url);
      return { ok: true, url };
    },
  });
  forgetLiveSession(`chime:url:${other.id}`);
  assert.equal(opened.length, 0);
  assert.equal(result.headed.existing, true);
  assert.equal(page.focused, true);
});

test('HITL open headed reconnects to the saved window instead of a new form', async () => {
  const started = await pauseCountryHitl();
  forgetLiveSession(`chime:url:${other.id}`);
  const metaPath = chimeMetaPath();
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  fs.writeFileSync(metaPath, JSON.stringify({ ...meta, headed_cdp: 'http://127.0.0.1:9333' }));
  const opened = [];
  const connected = [];
  const page = { bringToFront: async () => { page.focused = true; } };
  const result = await flowService.openApply({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    connectHeaded: async (cdp) => {
      connected.push(cdp);
      return { page };
    },
    openPage: (url) => {
      opened.push(url);
      return { ok: true, url };
    },
  });
  assert.equal(opened.length, 0, 'must not navigate to a blank job form');
  assert.deepEqual(connected, ['http://127.0.0.1:9333']);
  assert.equal(result.headed.existing, true);
  assert.equal(page.focused, true);
});

test('HITL open headed marks applied when the headed page already submitted', async () => {
  const started = await pauseCountryHitl();
  const page = {
    isClosed: () => false,
    url: () => 'https://job-boards.greenhouse.io/embed/job_app/confirmation?for=chime&token=1',
    bringToFront: async () => { page.focused = true; },
  };
  rememberLiveSession(`chime:url:${other.id}`, { page });
  const filled = [];
  const result = await flowService.openApply({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    openPage: () => {
      throw new Error('must not open a blank CLI form');
    },
    applyForm: async (opts) => {
      filled.push(opts);
      throw new Error('must not restore a new form after submit');
    },
  });
  forgetLiveSession(`chime:url:${other.id}`);
  assert.equal(page.focused, undefined);
  assert.equal(filled.length, 0);
  assert.equal(result.headed.submitted, true);
  assert.equal(result.latest.status, 'applied');
  assert.equal(result.latest.current_step, 'done');
  assert.equal(result.hitl, null);
});

test('HITL open headed marks applied when CDP reconnect finds a confirmation page', async () => {
  const started = await pauseCountryHitl();
  forgetLiveSession(`chime:url:${other.id}`);
  const metaPath = chimeMetaPath();
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  fs.writeFileSync(metaPath, JSON.stringify({ ...meta, headed_cdp: 'http://127.0.0.1:9650' }));
  const filled = [];
  const result = await flowService.openApply({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    connectHeaded: async () => ({
      page: {
        isClosed: () => false,
        url: () => 'https://job-boards.greenhouse.io/embed/job_app/confirmation?for=chime&token=1',
      },
    }),
    applyForm: async () => {
      filled.push(true);
      throw new Error('must not restore a new form after submit');
    },
    openPage: () => {
      throw new Error('must not open a blank form');
    },
  });
  assert.equal(filled.length, 0);
  assert.equal(result.headed.submitted, true);
  assert.equal(result.latest.status, 'applied');
  assert.equal(result.hitl, null);
});

test('HITL open headed launches a new form when the saved window is already closed', async () => {
  const started = await pauseCountryHitl();
  const page = {
    isClosed: () => true,
    url: () => 'https://job-boards.greenhouse.io/embed/job_app?for=chime',
    bringToFront: async () => { page.focused = true; },
  };
  rememberLiveSession(`chime:url:${other.id}`, { page });
  const opened = [];
  const filled = [];
  const result = await flowService.openApply({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    openPage: (url) => {
      opened.push(url);
      return { ok: true, url };
    },
    applyForm: async (opts) => {
      filled.push(opts);
      return {
        confirmed: false,
        remaining: [{ label: 'Country', field: 'country', key: 'profile.country' }],
      };
    },
  });
  forgetLiveSession(`chime:url:${other.id}`);
  assert.equal(page.focused, undefined);
  assert.equal(opened.length, 0, 'must not navigate to a blank job form');
  assert.equal(filled.length, 1);
  assert.equal(filled[0].reusePage, false);
  assert.equal(result.headed.restored, true);
});

test('HITL open headed launches a new form when CDP reconnect finds no page', async () => {
  const started = await pauseCountryHitl();
  forgetLiveSession(`chime:url:${other.id}`);
  const metaPath = chimeMetaPath();
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  fs.writeFileSync(metaPath, JSON.stringify({ ...meta, headed_cdp: 'http://127.0.0.1:9333' }));
  const filled = [];
  const result = await flowService.openApply({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    connectHeaded: async () => ({ page: null }),
    openPage: () => {
      throw new Error('must not open a blank CLI form');
    },
    applyForm: async (opts) => {
      filled.push(opts);
      return {
        confirmed: false,
        remaining: [{ label: 'Last Name', field: 'last_name' }],
      };
    },
  });
  assert.equal(filled.length, 1);
  assert.equal(result.headed.restored, true);
});

test('HITL open headed restores a half-filled form instead of opening a blank page', async () => {
  const started = await pauseCountryHitl();
  forgetLiveSession(`chime:url:${other.id}`);
  const opened = [];
  const filled = [];
  const result = await flowService.openApply({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    openPage: (url) => {
      opened.push(url);
      return { ok: true, url };
    },
    applyForm: async (opts) => {
      filled.push(opts);
      opts.onBrowser?.({ cdp: 'http://127.0.0.1:9333' });
      return {
        confirmed: false,
        remaining: [{ label: 'Country', field: 'country', key: 'profile.country' }],
      };
    },
  });
  assert.equal(opened.length, 0, 'must not navigate to a blank job form');
  assert.equal(filled.length, 1);
  assert.equal(filled[0].headed, true);
  assert.equal(filled[0].submit, false);
  assert.match(filled[0].playbook, /First Name - fill - Other/);
  assert.equal(result.headed.existing, true);
  assert.equal(result.headed.restored, true);
  assert.equal(result.latest.current_step, 'hitl');
  assert.equal(result.latest.status, 'paused');
  const meta = JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8'));
  assert.equal(meta.headed_cdp, 'http://127.0.0.1:9333');
});

test('replay pause keeps the headed Chrome debug URL for later reconnect', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: '- textbox "First Name" [ref=e1]: Owner',
    }),
    replayOthers: () => [],
  });
  await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    applyForm: async (opts) => {
      opts.onBrowser?.({ cdp: 'http://127.0.0.1:9444' });
      return {
        confirmed: false,
        remaining: [{ label: 'Last Name', field: 'last_name', key: 'profile.last_name' }],
      };
    },
  });
  const meta = JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8'));
  assert.equal(meta.headed_cdp, 'http://127.0.0.1:9444');
});

test('HITL snapshot ignores a blank headed page so it does not wipe captured form state', async () => {
  const started = await pauseCountryHitl();
  const before = JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8'));
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({
      url: 'about:blank',
      snapshot: '- generic [ref=e1]: New Tab',
    }),
  });
  const country = viewed.hitl.questions.find((row) => /^Country/i.test(row.label));
  assert.equal(Boolean(country?.captured), false);
  const after = JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8'));
  assert.equal(after.form_snapshot.includes('New Tab'), false);
  assert.match(after.form_snapshot || before.form_snapshot, /United States of America/);
});

test('applied confirmation closes the headed Chrome profile so it does not stay in the dock', async () => {
  const started = await pauseCountryHitl();
  const liveKey = `chime:url:${other.id}`;
  let closed = false;
  rememberLiveSession(liveKey, {
    page: {
      isClosed: () => false,
      url: () => 'https://job-boards.greenhouse.io/embed/job_app/confirmation?for=chime&token=1',
    },
    close: () => { closed = true; },
  });
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({
      url: 'https://job-boards.greenhouse.io/embed/job_app/confirmation?for=chime&token=1',
      title: 'Thank you for applying',
      snapshot: '- heading "Thank you for applying to Chime!" [level=1]',
    }),
  });
  assert.equal(viewed.latest.status, 'applied');
  assert.equal(closed, true);
  assert.equal(getLiveSession(liveKey), null);
  assert.equal(JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8')).headed_cdp || '', '');
});

test('HITL snapshot marks a one-page apply as done when the headed page shows confirmation', async () => {
  const started = await pauseCountryHitl();
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({
      url: 'https://job-boards.greenhouse.io/embed/job_app/confirmation?for=chime&token=8616359002',
      title: 'Thank you for applying',
      snapshot: '- heading "Thank you for applying to Chime!" [level=1]',
    }),
  });
  assert.equal(viewed.hitl, null);
  assert.equal(viewed.latest.status, 'applied');
  assert.equal(viewed.latest.current_step, 'done');
  assert.equal(viewed.nodes.done, 'current');
  assert.equal(viewed.replay_results[0].status, 'applied');
  assert.equal(viewed.replay_results[0].email, 'other@example.com');
});

test('HITL continue marks applied when the headed form already submitted', async () => {
  const started = await pauseCountryHitl();
  const result = await flowService.resumeHitl({
    role: 'admin',
    profileId: owner.id,
    body: {
      thread_id: started.latest.thread_id,
      profile_id: other.id,
      answers: [{ key: 'hitl.fix', value: '' }],
    },
    pageState: () => ({
      url: 'https://job-boards.greenhouse.io/embed/job_app/confirmation?for=chime&token=8616359002',
      title: 'Thank you for applying',
      snapshot: '- heading "Thank you for applying to Chime!" [level=1]',
    }),
    applyForm: async () => {
      throw new Error('must not replay after the application was submitted');
    },
  });
  assert.equal(result.latest.status, 'applied');
  assert.equal(result.latest.current_step, 'done');
  assert.equal(result.hitl, null);
  assert.equal(result.results[0].status, 'applied');
});

test('headed form answers are stored on the profile and reused on the next replay', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- combobox "Country" [expanded] [ref=e150]',
        '  - option "United States of America" [ref=e1]',
        '- combobox "How did you hear about us?" [ref=e2]',
        '- combobox "Have you previously worked for this organization" [ref=e3]',
        '- textbox "First Name" [ref=e4]: Owner',
        '- generic [ref=e5]: Resume/CV*',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    applyForm: async () => {
      throw new Error('Could not select Country (wanted select -; options United States of America | Canada)');
    },
  });
  flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e630]: United States of America',
        '- combobox "Country" [ref=e289]',
        '- textbox "Current Job Title" [ref=e308]: Content Engineer',
        '- generic [ref=e4]: LinkedIn',
        '- combobox "How did you hear about us?" [ref=e5]',
        '- generic [ref=e6]: No',
        '- combobox "Have you previously worked for this organization" [ref=e7]',
      ].join('\n'),
    }),
  });
  const saved = (await import('../src/models/profileModel.js')).getProfileById(other.id);
  assert.equal(saved.country, 'United States of America');
  assert.equal(saved.current_title, 'Content Engineer');
  const stored = JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8')).saved_answers[String(other.id)];
  assert.equal(stored['How did you hear about us?'], 'LinkedIn');
  assert.equal(stored['Have you previously worked for this organization'], 'No');

  flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({
      url: 'https://job-boards.greenhouse.io/embed/job_app/confirmation?for=chime&token=8616359002',
      title: 'Thank you for applying',
      snapshot: '- heading "Thank you for applying to Chime!" [level=1]',
    }),
  });
  assert.equal((await import('../src/models/profileModel.js')).getProfileById(other.id).country, 'United States of America');

  const calls = [];
  await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    applyForm: async (opts) => {
      calls.push(opts.playbook);
      return { confirmed: true };
    },
  });
  assert.match(calls[0], /Country - select - United States of America/);
  assert.match(calls[0], /How did you hear about us\? - select - LinkedIn/);
  assert.match(calls[0], /Have you previously worked for this organization - select - No/);
});

test('HITL capture does not overwrite a real location with typeahead junk', async () => {
  saveProfile('other@example.com', {
    name: 'Other User',
    phone: '555-0101',
    linkedin_url: 'https://www.linkedin.com/in/other/',
    default_resume: '/tmp/other.docx',
    location: 'Austin, Texas, United States',
  });
  const started = await pauseCountryHitl();
  flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e1]: asdsfdfdf',
        '- combobox "Location (City)" [ref=e2]',
        '- generic [ref=e3]: United States of America',
        '- combobox "Country" [ref=e4]',
      ].join('\n'),
    }),
  });
  const saved = (await import('../src/models/profileModel.js')).getProfileById(other.id);
  assert.equal(saved.location, 'Austin, Texas, United States');
});

test('HITL snapshot captures headed form answers and saves them on the profile', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- combobox "Country" [expanded] [ref=e150]',
        '  - option "United States of America" [ref=e1]',
        '  - option "Canada" [ref=e2]',
        '- textbox "First Name" [ref=e1]: Owner',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    applyForm: async () => {
      throw new Error('Could not select Country (wanted select -; options United States of America | Canada)');
    },
  });
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e630]: United States of America',
        '- combobox "Country" [ref=e289]',
        '- textbox "Current Job Title" [ref=e308]: Content Engineer',
      ].join('\n'),
    }),
  });
  const country = viewed.hitl.questions.find((row) => /^Country/i.test(row.label));
  assert.equal(country.value, 'United States of America');
  assert.equal(country.captured, true);
  const saved = (await import('../src/models/profileModel.js')).getProfileById(other.id);
  assert.equal(saved.country, 'United States of America');
});

test('select errors pause HITL with the form dropdown options', async () => {
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [other.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/confirmation',
      title: 'Thanks for applying',
      snapshot: [
        '- combobox "Country" [expanded] [ref=e150]',
        '  - option "United States of America" [ref=e1]',
        '  - option "Canada" [ref=e2]',
        '- textbox "First Name" [ref=e1]: Owner',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  const result = await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [other.id] },
    applyForm: async () => {
      throw new Error('Could not select Country (wanted select -; options United States of America | Canada)');
    },
  });
  const question = result.hitl.questions[0];
  assert.equal(result.latest.current_step, 'hitl');
  assert.equal(question.label, 'Country');
  assert.equal(question.key, 'profile.country');
  assert.deepEqual(question.options, ['United States of America', 'Canada']);
});

function writeDocx(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-docx-'));
  fs.mkdirSync(path.join(dir, 'word'));
  fs.writeFileSync(
    path.join(dir, 'word', 'document.xml'),
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
  );
  const file = path.join(dir, 'resume.docx');
  execFileSync('zip', ['-q', '-r', file, 'word'], { cwd: dir });
  return file;
}

test('replay proposes resume answers into the playbook and pauses for review before filling', async () => {
  const resume = writeDocx('Santosh Reddy · Austin, Texas, United States · Software Engineer');
  const reviewer = saveProfile('rag@example.com', {
    name: 'Rag User',
    phone: '555-0199',
    default_resume: resume,
  });
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: owner.id,
    replay_profile_ids: [reviewer.id],
  });
  await flowService.stopRecording({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id },
    stopRecord: () => ({
      code: "await page.getByLabel('First Name').fill('Owner');",
    }),
    pageState: () => ({
      url: 'https://boards.greenhouse.io/chime/jobs/1',
      title: 'Apply',
      snapshot: [
        '- combobox "Location (City)" [ref=e2]',
        '- combobox "Country" [expanded] [ref=e150]',
        '  - option "United States of America" [ref=e1]',
        '- textbox "First Name" [ref=e1]: Owner',
      ].join('\n'),
    }),
    replayOthers: () => [],
  });
  let applied = false;
  const result = await flowService.replayOthers({
    role: 'admin',
    profileId: owner.id,
    body: { thread_id: started.latest.thread_id, profile_ids: [reviewer.id] },
    applyForm: async () => {
      applied = true;
      return { confirmed: true, ok: true };
    },
    chat: async () => ({ message: { content: '{}' } }),
  });
  assert.equal(applied, true);
  assert.equal(result.latest.current_step, 'done');
  assert.match(result.results[0].playbook, /Austin, Texas, United States/);
});

test('admin snapshot follows a teacher thread even when logged in as a different profile', () => {
  const { started } = startTeacher({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    teacher_profile_id: other.id,
    replay_profile_ids: [],
  });
  assert.equal(started.latest.profile_id, other.id);
  assert.equal(started.nodes.record, 'current');
  const detail = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
  });
  assert.equal(detail.latest?.thread_id, started.latest.thread_id);
  assert.equal(detail.latest?.profile_id, other.id);
  assert.equal(detail.nodes.record, 'current');
});

test('incomplete apply passport blocks teacher auto-fill', async () => {
  const teacher = saveProfile('passport-gate@example.com', completePassport({
    email: 'passport-gate@example.com',
    expected_salary: '',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  assert.equal(started.passport.ready, false);
  assert.equal(started.passport.filled, 19);
  assert.match(started.fill_progress.detail, /19\/20/);
  const filled = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
      ].join('\n'),
    }),
  });
  await viewed.fill_pending;
  assert.equal(filled.length, 0);
  assert.match(viewed.passport.label, /19\/20/);
  assert.match(viewed.fill_progress.detail, /19\/20/);
});

test('complete apply passport lets teacher auto-fill run', async () => {
  const teacher = saveProfile('passport-ready@example.com', completePassport({
    email: 'passport-ready@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  assert.equal(started.passport.ready, true);
  const filled = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true, filled: ['First Name'] };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
      ].join('\n'),
    }),
  });
  await viewed.fill_pending;
  assert.equal(filled.length, 1);
});

test('teacher live fill uses applyForm with submit false so comboboxes are clicked', async () => {
  const teacher = saveProfile('passport-combo@example.com', completePassport({
    email: 'passport-combo@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const applied = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    applyForm: async (opts) => {
      applied.push(opts);
      return { ok: true, filled: ['Country'] };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: Country*',
        '- combobox "Country" [ref=e1]',
        '- generic [ref=e2]: First Name*',
        '- textbox "First Name" [ref=e3]',
      ].join('\n'),
    }),
  });
  await viewed.fill_pending;
  assert.equal(applied.length, 1);
  assert.equal(applied[0].submit, false);
  assert.match(applied[0].playbook, /Country/);
});

test('fill progress carries a heartbeat so the Now line never looks frozen', () => {
  const now = Date.parse('2026-10-26T12:00:00.000Z');
  const fresh = flowService.fillProgress({
    fill_stage: 'live',
    fill_detail: 'Filling Country · 9/18',
    fill_heartbeat_at: new Date(now).toISOString(),
  }, {}, now);
  assert.equal(fresh.detail, 'Filling Country · 9/18');
  assert.equal(fresh.heartbeat_at, new Date(now).toISOString());
  assert.equal(fresh.age_ms, 0);
  assert.equal(fresh.alive, true);
  const stale = flowService.fillProgress({
    fill_stage: 'live',
    fill_detail: 'Filling Country · 9/18',
    fill_heartbeat_at: new Date(now - 4000).toISOString(),
  }, {}, now);
  assert.ok(stale.age_ms >= 4000);
  assert.equal(stale.alive, false);
  const watching = flowService.fillProgress({
    fill_stage: 'finish',
    fill_detail: 'Waiting for you to review and submit · watching the headed page',
    fill_heartbeat_at: new Date(now - 5000).toISOString(),
  }, {}, now);
  assert.equal(watching.alive, true);
  assert.equal(watching.stages.at(-1).state, 'current');
});

test('empty form snapshot waits for the application form without marking fill done', async () => {
  const teacher = saveProfile('heartbeat-form@example.com', completePassport({
    email: 'heartbeat-form@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const filled = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true };
    },
    watchPage: () => ({ url: JOB_URL, snapshot: '- heading "Job" [level=1]' }),
  });
  await viewed.fill_pending;
  assert.equal(filled.length, 0);
  assert.match(viewed.fill_progress.detail, /form to appear/i);
  assert.ok(viewed.fill_progress.heartbeat_at);
  const meta = JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8'));
  assert.equal(meta.teacher_fill_done, false);
});

test('recording snapshot switches off a blank tab and fills the live form', async () => {
  const teacher = saveProfile('heartbeat-tab@example.com', completePassport({
    email: 'heartbeat-tab@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  let selected = 0;
  const watched = snapshotFormPage({
    session: started.latest.thread_id,
    run: (args) => {
      const cmd = args.filter((item) => !String(item).startsWith('-s='));
      if (cmd[0] === 'tab-select') selected = Number(cmd[1]);
      if (cmd[0] === 'tab-list') {
        return {
          stdout: [
            '[0] about:blank New Tab',
            `[1] ${JOB_URL} Careers`,
          ].join('\n'),
          status: 0,
        };
      }
      if (cmd[0] === 'snapshot' && selected === 0) {
        return {
          stdout: [
            '### Page',
            '- Page URL: about:blank',
            '- Page Title: New Tab',
            '### Snapshot',
            '- generic [ref=e1]: New Tab',
          ].join('\n'),
          status: 0,
        };
      }
      return {
        stdout: [
          '### Page',
          `- Page URL: ${JOB_URL}`,
          '- Page Title: Careers',
          '### Snapshot',
          '- generic [ref=e0]: First Name*',
          '- textbox "First Name" [ref=e1]',
        ].join('\n'),
        status: 0,
      };
    },
  });
  const filled = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true, filled: ['First Name'] };
    },
    watchPage: () => watched,
  });
  await viewed.fill_pending;
  assert.equal(filled.length, 1);
  assert.equal(/form to appear/i.test(viewed.fill_progress.detail || ''), false);
});

test('blank tab switch still waits when no form fields exist', async () => {
  const teacher = saveProfile('heartbeat-blank@example.com', completePassport({
    email: 'heartbeat-blank@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const filled = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true };
    },
    watchPage: () => ({
      url: 'about:blank',
      snapshot: '- generic [ref=e1]: New Tab',
      switched: true,
    }),
  });
  await viewed.fill_pending;
  assert.equal(filled.length, 0);
  assert.match(viewed.fill_progress.detail, /Switching to the application tab/);
  const meta = JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8'));
  assert.equal(meta.teacher_fill_done, false);
});

test('passport completes then auto-fill resumes on the next snapshot', async () => {
  const teacher = saveProfile('heartbeat-resume@example.com', completePassport({
    email: 'heartbeat-resume@example.com',
    expected_salary: '',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const filled = [];
  const first = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
      ].join('\n'),
    }),
  });
  await first.fill_pending;
  assert.equal(filled.length, 0);
  assert.match(first.fill_progress.detail, /finish Profile/);
  saveProfile('heartbeat-resume@example.com', completePassport({
    email: 'heartbeat-resume@example.com',
  }));
  const second = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true, filled: ['First Name'] };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
      ].join('\n'),
    }),
  });
  await second.fill_pending;
  assert.equal(filled.length, 1);
});

test('live fill progress ticks the current field onto the Now line', async () => {
  const teacher = saveProfile('heartbeat-live@example.com', completePassport({
    email: 'heartbeat-live@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  let ticked = '';
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    applyForm: async (opts) => {
      opts.onProgress?.({ turn: 9, last_command: 'select Country' });
      ticked = JSON.parse(fs.readFileSync(chimeMetaPath(), 'utf8')).fill_detail || '';
      return { ok: true, filled: ['Country'] };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: Country*',
        '- combobox "Country" [ref=e1]',
        '- generic [ref=e2]: First Name*',
        '- textbox "First Name" [ref=e3]',
      ].join('\n'),
    }),
  });
  await viewed.fill_pending;
  assert.match(ticked, /Country/);
  assert.match(ticked, /9/);
});

test('unmatched combobox is left for the human and fill continues to finish', async () => {
  const teacher = saveProfile('heartbeat-mismatch@example.com', completePassport({
    email: 'heartbeat-mismatch@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    applyForm: async (opts) => {
      opts.onProgress?.({ turn: 1, last_command: 'Could not match Country — left for you' });
      throw new Error('Could not select Country (wanted United States)');
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: Country*',
        '- combobox "Country" [ref=e1]',
      ].join('\n'),
    }),
  });
  await viewed.fill_pending;
  const done = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({ url: JOB_URL, snapshot: '- combobox "Country" [ref=e1]' }),
  });
  assert.equal(done.fill_progress.stage, 'finish');
  assert.match(done.fill_progress.detail, /left for you|watching/i);
});

test('LLM timeout skips leftover and still fills the live form', async () => {
  const teacher = saveProfile('heartbeat-llm@example.com', completePassport({
    email: 'heartbeat-llm@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const filled = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    llmTimeoutMs: 20,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true, filled: ['First Name'] };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
        '- generic [ref=e2]: Have you previously worked for this organization?*',
        '- textbox "Have you previously worked for this organization?" [ref=e3]',
      ].join('\n'),
    }),
    chat: () => new Promise(() => {}),
  });
  await viewed.fill_pending;
  assert.equal(filled.length, 1);
});

test('stale teacher_fill_running is cleared so fill is not stuck forever', async () => {
  const teacher = saveProfile('heartbeat-stale@example.com', completePassport({
    email: 'heartbeat-stale@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const metaPath = chimeMetaPath();
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  fs.writeFileSync(metaPath, JSON.stringify({
    ...meta,
    teacher_fill_running: true,
    fill_stage: 'live',
    fill_detail: 'Filling Country',
    fill_heartbeat_at: new Date(Date.now() - 20000).toISOString(),
  }));
  const filled = [];
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: (opts) => {
      filled.push(opts);
      return { ok: true, filled: ['First Name'] };
    },
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
      ].join('\n'),
    }),
  });
  await viewed.fill_pending;
  const next = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  assert.equal(next.teacher_fill_running, false);
  assert.ok(filled.length === 1 || /stalled/i.test(String(next.fill_detail || viewed.fill_progress.detail)));
});

test('finish stays current while watching the headed page for submit', async () => {
  const teacher = saveProfile('heartbeat-watch@example.com', completePassport({
    email: 'heartbeat-watch@example.com',
  }));
  const { started } = startTeacher({
    role: 'admin',
    profileEmail: 'admin@example.com',
    teacher_profile_id: teacher.id,
    replay_profile_ids: [],
  });
  const viewed = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    fillPage: () => ({ ok: true, filled: ['First Name'] }),
    watchPage: () => ({
      url: JOB_URL,
      snapshot: [
        '- generic [ref=e0]: First Name*',
        '- textbox "First Name" [ref=e1]',
      ].join('\n'),
    }),
  });
  await viewed.fill_pending;
  const watching = flowService.snapshot({
    role: 'admin',
    profileId: owner.id,
    profileEmail: 'admin@example.com',
    company: started.company,
    watchPage: () => ({
      url: JOB_URL,
      snapshot: '- textbox "First Name" [ref=e1]: Santosh',
    }),
  });
  assert.equal(watching.fill_progress.stage, 'finish');
  assert.equal(watching.fill_progress.stages.at(-1).state, 'current');
  assert.match(watching.fill_progress.detail, /watching the headed page|Waiting for you/i);
  assert.ok(watching.fill_progress.heartbeat_at);
});

test('missing job link is rejected', () => {
  assert.throws(
    () => flowService.startApply({
      role: 'owner',
      profileId: owner.id,
      profileEmail: 'owner@example.com',
      body: {},
    }),
    /Job link is required/,
  );
});
