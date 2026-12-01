import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-upload-resume-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { insertRun, updateRun } = await import('../src/models/applyRunModel.js');
const { uploadResumeForRun, pickAndUploadResumeForRun } = await import('../src/services/applyRunService.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { saveProfile } = await import('../src/services/profileService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');

initDatabase();
const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };

const resumePath = path.join(tmpRoot, 'resume.docx');
fs.writeFileSync(resumePath, 'Example resume');

const email = 'manual-upload@example.test';
saveProfile(email, {
  name: 'Manual Upload', first_name: 'Manual', last_name: 'Upload', preferred_name: 'Manual',
  phone: '555-0100', default_resume: resumePath, country: 'United States', location: 'Chicago, IL',
});

// Mirrors the real "Choose a File" / Google Drive / Dropbox widget from Greenhouse's
// classic uploader -- the exact shape the manual button needs to handle correctly.
const UPLOAD_SNAPSHOT = [
  '- link "Choose a File" [ref=e1] [cursor=pointer]',
  '- link "Google Drive" [ref=e2] [cursor=pointer]',
  '- link "Dropbox" [ref=e3] [cursor=pointer]',
  '- textbox "Email" [ref=e50]',
].join('\n');

function mockCli({ snapshot = UPLOAD_SNAPSHOT } = {}) {
  const calls = [];
  const cli = (args) => {
    calls.push(args);
    if (args.includes('snapshot')) return { stdout: snapshot };
    if (args.includes('run-code')) {
      return { stdout: `### Result\n${JSON.stringify({ failed: [], pendingUploads: [{ label: 'Resume/CV', value: resumePath }] })}` };
    }
    if (args.includes('upload')) return { stdout: 'uploaded' };
    return { stdout: '' };
  };
  return { cli, calls };
}

function makeRun(status = 'needs_input') {
  const job = saveJobLink(adminUser, { url: `https://boards.greenhouse.io/manual-upload/jobs/${Math.random()}` });
  const run = insertRun({ job_url: job.url, email, batch_session: 'upload-test-session' });
  updateRun(run.id, { status, tab_index: 0 });
  return run.id;
}

test('uploadResumeForRun clicks the matched upload control and uploads the resume', async () => {
  const id = makeRun();
  const { cli, calls } = mockCli();
  const result = await uploadResumeForRun(adminUser, id, cli);
  assert.equal(result.ok, true);
  assert.equal(result.resumePath, resumePath);
  assert.ok(calls.some((args) => args.includes('tab-select')), 'should select the run\'s own tab first');
  const uploadCall = calls.find((args) => args.includes('upload'));
  assert.ok(uploadCall, 'should call the CLI upload command');
  assert.ok(uploadCall.includes(resumePath), 'should upload this customer\'s resume path');
});

// Confirmed live (Nimble Way, run 328): other tabs in the same shared window open and
// close constantly, so by the time an admin clicks "Auto-upload resume" the stored
// tab_index has very likely drifted -- tab-select on that stale index silently lands on
// an unrelated job's tab instead of this one, with no error. uploadResumeForRun must
// re-resolve the tab the tag-aware way (same as focusRun) before selecting it.
test('uploadResumeForRun re-resolves a drifted tab_index instead of trusting the stored value', async () => {
  const id = makeRun();
  updateRun(id, { tab_index: 9 });
  const calls = [];
  const cli = (args) => {
    calls.push(args);
    if (args.includes('run-code')) {
      // The run's tab has since moved to index 2 -- resolveTabIndex's own run-code call
      // reports that; fillFromPlaybook's later run-code call (same mock) reuses this same
      // canned attach response, which is fine since this test only checks tab-select.
      return { stdout: `### Result\n${JSON.stringify({ index: 2, failed: [], pendingUploads: [{ label: 'Resume/CV', value: resumePath }] })}` };
    }
    if (args.includes('snapshot')) return { stdout: UPLOAD_SNAPSHOT };
    if (args.includes('upload')) return { stdout: 'uploaded' };
    return { stdout: '' };
  };
  const result = await uploadResumeForRun(adminUser, id, cli);
  assert.equal(result.ok, true);
  const tabSelectCall = calls.find((args) => args.includes('tab-select'));
  assert.deepEqual(tabSelectCall, [`-s=upload-test-session`, 'tab-select', '2'], 'should select the tab\'s real current index, not the stale stored one');
});

// Confirmed live (Jobgether, on Lever): once a page shows its own "There was an error
// verifying your application" banner from an earlier blocked/incomplete submit attempt,
// it stays wedged there -- neither auto-upload nor manual-pick could attach a resume
// afterward, not because either upload mechanism was wrong, but because the page's own
// client-side state never recovered on its own. uploadResumeForRun must reload the page
// once it sees this banner, then proceed on the now-clean page.
test('uploadResumeForRun reloads a page stuck on its own verification error before attaching', async () => {
  const id = makeRun();
  const run = (await import('../src/models/applyRunModel.js')).getRunById(id);
  const calls = [];
  let snapshotCount = 0;
  const cli = (args) => {
    calls.push(args);
    if (args.includes('snapshot')) {
      snapshotCount += 1;
      // Real shape confirmed live: the error banner and real form controls coexist on the
      // same page (the banner doesn't replace the form) -- include a control here too so
      // waitForForm's own retry-until-controls-exist loop doesn't spin needlessly.
      return {
        stdout: snapshotCount === 1
          ? `- paragraph: ✱ There was an error verifying your application. Please try again.\n${UPLOAD_SNAPSHOT}`
          : UPLOAD_SNAPSHOT,
      };
    }
    if (args.includes('run-code')) {
      return { stdout: `### Result\n${JSON.stringify({ failed: [], pendingUploads: [{ label: 'Resume/CV', value: resumePath }] })}` };
    }
    if (args.includes('upload')) return { stdout: 'uploaded' };
    return { stdout: '' };
  };
  const result = await uploadResumeForRun(adminUser, id, cli);
  assert.equal(result.ok, true);
  const gotoCall = calls.find((args) => args.includes('goto'));
  assert.ok(gotoCall, 'should reload the page once it sees the stuck verification error');
  assert.ok(gotoCall.includes(run.job_url), 'should reload to this same job\'s own URL');
  const gotoIndex = calls.indexOf(gotoCall);
  // clearPendingFileChoosers (unrelated to this fix) also issues its own 'upload' calls
  // before any of this runs, looping until this mock's canned response happens to clear
  // its own break condition -- the LAST 'upload' call is the real, post-recovery one that
  // matters here, not whichever 'upload' call happens to come first.
  const lastUploadIndex = calls.map((args) => args.includes('upload')).lastIndexOf(true);
  assert.ok(gotoIndex < lastUploadIndex, 'the reload must happen before the resume actually gets uploaded');
});

test('uploadResumeForRun rejects a run with no open browser tab', async () => {
  const id = makeRun('stopped');
  const { cli } = mockCli();
  await assert.rejects(() => uploadResumeForRun(adminUser, id, cli), /no open browser tab/);
});

test('uploadResumeForRun rejects when the page has no recognizable upload control', async () => {
  const id = makeRun();
  const { cli } = mockCli({ snapshot: '- textbox "Email" [ref=e1]\n- button "Submit" [ref=e2]' });
  await assert.rejects(() => uploadResumeForRun(adminUser, id, cli), /No upload control/);
});

test('uploadResumeForRun requires admin', async () => {
  const id = makeRun();
  const { cli } = mockCli();
  await assert.rejects(() => uploadResumeForRun({ role: 'customer' }, id, cli));
});

// Playwright intercepts every file chooser on an automated tab for its whole life, so a
// human clicking that page's own upload control never sees a real dialog -- the only way
// to get one is to ask for a file somewhere else entirely. pickFile stands in for the real
// native macOS picker (osascript) in these tests; the delivery into the page afterward
// reuses the exact same click+CLI-upload mechanism "Auto-upload resume" already uses.
const chosenPath = path.join(tmpRoot, 'chosen-by-hand.docx');
fs.writeFileSync(chosenPath, 'Hand-picked resume');

test('pickAndUploadResumeForRun uploads whatever file the human picked, not the automatic one', async () => {
  const id = makeRun();
  const { cli } = mockCli();
  const pickFile = async () => chosenPath;
  const result = await pickAndUploadResumeForRun(adminUser, id, cli, pickFile);
  assert.equal(result.ok, true);
  assert.equal(result.resumePath, chosenPath);
});

test('pickAndUploadResumeForRun reports a clear error when the human cancels the picker', async () => {
  const id = makeRun();
  const { cli } = mockCli();
  const pickFile = async () => null;
  await assert.rejects(() => pickAndUploadResumeForRun(adminUser, id, cli, pickFile), /no file was selected/i);
});

test('pickAndUploadResumeForRun rejects a run with no open browser tab without ever prompting', async () => {
  const id = makeRun('stopped');
  const { cli } = mockCli();
  let promptedFileDialog = false;
  const pickFile = async () => { promptedFileDialog = true; return chosenPath; };
  await assert.rejects(() => pickAndUploadResumeForRun(adminUser, id, cli, pickFile), /no open browser tab/);
  assert.equal(promptedFileDialog, false, 'should fail fast instead of popping a dialog for a run that can\'t accept it anyway');
});

test('pickAndUploadResumeForRun requires admin', async () => {
  const id = makeRun();
  const { cli } = mockCli();
  const pickFile = async () => chosenPath;
  await assert.rejects(() => pickAndUploadResumeForRun({ role: 'customer' }, id, cli, pickFile));
});
