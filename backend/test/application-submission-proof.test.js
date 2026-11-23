import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'application-proof-'));
process.env.DICE_PROJECT_ROOT = root;
process.env.DICE_DB_PATH = path.join(root, 'test.db');

const { applicationProofTab, applicationWasSubmitted, confirmSubmissionWithVision, saveApplicationSubmissionProof } =
  await import('../src/services/applicationSubmissionProof.js');
const { getDb } = await import('../src/db/database.js');
const { getRunById, insertRun, updateRun } = await import('../src/models/applyRunModel.js');
const { captureRunScreenshot } = await import('../src/services/runScreenshotMonitor.js');
const { captureStageOneMonitor, monitorStatus } = await import('../src/services/stageOneMonitor.js');
const { insertPreparedJob } = await import('../src/models/jobResumePrepModel.js');
const { insertJobLink } = await import('../src/models/jobLinkModel.js');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFioAAAAASUVORK5CYII=', 'base64');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

function runAt(url, status = 'waiting') {
  const run = insertRun({
    job_url: url, job_title: 'Machine Learning Engineer', company: 'Example',
    email: 'santosh@example.test', name: 'Santosh Reddy Pasunooru', batch_session: 'apply-example',
  });
  updateRun(run.id, { status, tab_index: 0 });
  return getRunById(run.id);
}

function confirmationPage(text, hasSubmit = false) {
  return {
    getByRole: () => ({ filter: () => ({ count: async () => Number(hasSubmit) }) }),
    locator: () => ({ innerText: async () => text }),
  };
}

test('accepts explicit submission confirmation and excludes review and generic careers text', async () => {
  assert.equal(await applicationWasSubmitted(confirmationPage('Thank you for applying!')), true);
  assert.equal(await applicationWasSubmitted(confirmationPage('Your application has been successfully submitted.')), true);
  assert.equal(await applicationWasSubmitted(confirmationPage('Thanks for your interest in our company.')), false);
  assert.equal(await applicationWasSubmitted(confirmationPage('Your application will be submitted when you continue.')), false);
  assert.equal(await applicationWasSubmitted(confirmationPage('Thank you for applying', true)), false);
});

// Confirmed live (Accuity Delivery Systems/Dayforce, run 327): Dayforce prints "Thank you
// for applying. If you have any further questions, please contact..." as permanent FOOTER
// text on every step of its multi-step form, not a one-time confirmation -- this text was
// already sitting in the page body while the candidate was still on step 1 of 3
// ("Candidate Info") with every field empty, which got wrongly saved as submission proof
// and the run wrongly marked 'submitted'. A real confirmation page has no more form left to
// fill, so a visible "Next"/"Update"/"Save"/"Continue" button (a multi-step form still in
// progress) must block the match the same way an unmistakable "Submit Application" button
// already did, regardless of what boilerplate text happens to already be in the body.
function pageWithButton(text, visibleButtonName) {
  return {
    getByRole: (role, { name }) => ({
      filter: () => ({ count: async () => (visibleButtonName && name.test(visibleButtonName) ? 1 : 0) }),
    }),
    locator: () => ({ innerText: async () => text }),
  };
}

test('does not mistake permanent footer boilerplate for a real confirmation while a multi-step form is still in progress', async () => {
  const footer = 'Thank you for applying. If you have any further questions, please contact careers@accuityhealthcare.com.';
  assert.equal(await applicationWasSubmitted(pageWithButton(footer, 'Next')), false, 'a visible Next button means the form has more steps left');
  assert.equal(await applicationWasSubmitted(pageWithButton(footer, 'Update')), false, 'a visible Update button means a sub-section is still editable');
  assert.equal(await applicationWasSubmitted(pageWithButton(footer, 'Continue')), false);
  assert.equal(await applicationWasSubmitted(pageWithButton(footer, 'Save and Continue')), false);
  assert.equal(await applicationWasSubmitted(pageWithButton(footer, null)), true, 'the same footer text with no mid-form button left is a real confirmation');
});

// Second, independent defense layer requested after the Dayforce false positive: look at
// the actual screenshot, not just the words, before trusting a text-based "confirmed"
// verdict. Available for every ATS (not just Workday), reusing the same Workday-only
// vision model/key gate already used elsewhere, and the same fail-open philosophy -- an
// unconfigured or broken model must never permanently block a real confirmation.
test('confirmSubmissionWithVision trusts the text check alone when no vision model is configured', async (t) => {
  delete process.env.STAGE_ONE_VISION_MODEL;
  delete process.env.OPENROUTER_API_KEY;
  let called = false;
  const chat = async () => { called = true; return { message: { content: '{"confirmed":false}' } }; };
  assert.equal(await confirmSubmissionWithVision({ image: png.toString('base64') }, chat), true);
  assert.equal(called, false, 'should not call the model at all when it is not configured');
});

test('confirmSubmissionWithVision overrides a text-based false positive when the screenshot shows the form is still in progress', async (t) => {
  process.env.STAGE_ONE_VISION_MODEL = 'test-vision-model';
  process.env.OPENROUTER_API_KEY = 'test-key';
  t.after(() => { delete process.env.STAGE_ONE_VISION_MODEL; delete process.env.OPENROUTER_API_KEY; });
  const chat = async () => ({ message: { content: '{"confirmed":false}' } });
  assert.equal(await confirmSubmissionWithVision({ image: png.toString('base64'), jobTitle: 'AI Engineer', company: 'Accuity' }, chat), false);
});

test('confirmSubmissionWithVision agrees with a genuine confirmation screenshot', async (t) => {
  process.env.STAGE_ONE_VISION_MODEL = 'test-vision-model';
  process.env.OPENROUTER_API_KEY = 'test-key';
  t.after(() => { delete process.env.STAGE_ONE_VISION_MODEL; delete process.env.OPENROUTER_API_KEY; });
  const chat = async () => ({ message: { content: '{"confirmed":true}' } });
  assert.equal(await confirmSubmissionWithVision({ image: png.toString('base64') }, chat), true);
});

test('confirmSubmissionWithVision fails open to the text check\'s own verdict when the model call breaks', async (t) => {
  process.env.STAGE_ONE_VISION_MODEL = 'test-vision-model';
  process.env.OPENROUTER_API_KEY = 'test-key';
  t.after(() => { delete process.env.STAGE_ONE_VISION_MODEL; delete process.env.OPENROUTER_API_KEY; });
  const chat = async () => { throw new Error('model unavailable'); };
  assert.equal(await confirmSubmissionWithVision({ image: png.toString('base64') }, chat), true);
});

test('finds the tracked tab after its index changes and ignores another job at the old index', () => {
  const previousTab = { companyApplyRunId: 20 };
  const ownTab = { companyApplyRunId: 10 };
  const page = { context: () => ({ pages: () => [previousTab, ownTab] }) };
  assert.equal(applicationProofTab(page, 10, 0), ownTab);
  assert.equal(applicationProofTab(page, 30, 0), null);
});

test('saves one private PNG per application in the local profile/date folder', () => {
  const run = runAt('https://example.com/jobs/1');
  const desktopRoot = path.join(root, 'fixed-date-desktop');
  assert.equal(saveApplicationSubmissionProof(run, png, { desktopRoot, date: new Date(2026, 10, 21, 23, 59) }), true);
  assert.equal(saveApplicationSubmissionProof(run, Buffer.from('replacement'), { desktopRoot, date: new Date(2026, 10, 22) }), true);

  const expected = path.join(desktopRoot, 'CompanyApply', 'Santosh Reddy Pasunooru',
    '2026-11-21', 'Example - Machine Learning Engineer', 'Application Submitted.png');
  assert.deepEqual(fs.readFileSync(expected), png);
  assert.equal(fs.statSync(expected).mode & 0o777, 0o600);
  assert.equal(fs.existsSync(path.join(desktopRoot, 'CompanyApply', run.name, '2026-11-22')), false);
});

test('both browser monitors save a confirmed frame and reject non-confirmation or a different origin', async (t) => {
  const originalHomedir = os.homedir;
  t.after(() => {
    os.homedir = originalHomedir;
    syncBuiltinESMExports();
  });
  os.homedir = () => root;
  syncBuiltinESMExports();
  const workday = runAt('https://example.myworkdayjobs.com/job/2');
  const greenhouse = runAt('https://boards.greenhouse.io/example/jobs/3', 'needs_input');
  const review = runAt('https://boards.greenhouse.io/example/jobs/4');
  const wrongTab = runAt('https://boards.greenhouse.io/example/jobs/5');

  const frame = (host, confirmed) => ({
    status: 0, stdout: '### Result\n' + JSON.stringify({ image: png.toString('base64'), host, confirmed, evidence: {} }),
  });

  await captureRunScreenshot(review, () => frame('boards.greenhouse.io', false));
  await captureRunScreenshot(wrongTab, () => frame('example.com', true));
  await captureRunScreenshot(greenhouse, () => frame('boards.greenhouse.io', true));
  const observation = await captureStageOneMonitor({ run: workday, captureOnly: true,
    runCli: () => frame('example.myworkdayjobs.com', true) });
  assert.equal(observation.step, 'submitted');
  assert.deepEqual(monitorStatus(workday.id).actions, []);

  const getProof = getDb().prepare('SELECT screenshot_path FROM application_submission_proofs WHERE run_id = ?');
  assert.equal(getProof.get(review.id), undefined);
  assert.equal(getProof.get(wrongTab.id), undefined);
  for (const run of [workday, greenhouse]) {
    const { screenshot_path: filename } = getProof.get(run.id);
    assert.ok(filename.startsWith(path.join(root, 'Desktop', 'CompanyApply', run.name)));
    assert.equal(path.basename(filename), 'Application Submitted.png');
    assert.deepEqual(fs.readFileSync(filename), png);
  }
  // workday and greenhouse are genuinely different jobs (different job_url) that happen to
  // share the exact same company+title -- confirmed live (two separate Artefact postings):
  // without disambiguating, the second one to confirm silently never gets its screenshot
  // written, because the first job's file already exists in that shared folder.
  const greenhouseFolder = path.basename(path.dirname(getProof.get(greenhouse.id).screenshot_path));
  const workdayFolder = path.basename(path.dirname(getProof.get(workday.id).screenshot_path));
  assert.equal(greenhouseFolder, 'Example - Machine Learning Engineer', 'the first job to confirm keeps the plain folder name');
  assert.notEqual(workdayFolder, greenhouseFolder, 'the second job must not collide with the first\'s folder');
  assert.ok(workdayFolder.startsWith('Example - Machine Learning Engineer'), 'still recognizable as the same company/title');
});

test('lands in the same folder as that job\'s own tailored resume when one was prepared', () => {
  insertJobLink({ url: 'https://example.com/jobs/tailored', title: 'Staff Engineer', company: 'Acme' });
  const run = runAt('https://example.com/jobs/tailored');
  const desktopRoot = path.join(root, 'tailored-desktop');
  const resumeFolder = path.join(desktopRoot, 'CompanyApply', 'Santosh Reddy Pasunooru', '2026-11-21', 'Acme - Staff Engineer');
  const resumePath = path.join(resumeFolder, 'Santosh Reddy Pasunooru_Resume.docx');
  fs.mkdirSync(resumeFolder, { recursive: true });
  fs.writeFileSync(resumePath, 'resume');
  insertPreparedJob({
    job_url: run.job_url, job_title: run.job_title, company: run.company,
    customer_email: run.email, customer_name: run.name, resume_path: resumePath,
    ats_before: 30, ats_after: 70,
  });
  assert.equal(saveApplicationSubmissionProof(run, png, { desktopRoot }), true);
  const expected = path.join(resumeFolder, 'Application Submitted.png');
  assert.deepEqual(fs.readFileSync(expected), png);
});
