import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-submitted-status-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const runs = await import('../src/models/applyRunModel.js');
const { captureRunScreenshotNow, markRunSubmittedForRun } = await import('../src/services/applyRunService.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');

initDatabase();
const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFioAAAAASUVORK5CYII=', 'base64');

function makeRun(status, email = `submitted-${Math.random()}@example.test`) {
  const job = saveJobLink(adminUser, { url: `https://boards.greenhouse.io/submitted-status/jobs/${Math.random()}` });
  const run = runs.insertRun({ job_url: job.url, email, batch_session: 'submitted-session' });
  runs.updateRun(run.id, { status, tab_index: 0 });
  return { id: run.id, email, jobUrl: job.url };
}

// A job our own automation already gave up on (status 'error'/'needs_input'/'paused')
// can still be submitted by a human by hand -- once a screenshot capture confirms that,
// the job is done and should behave exactly like an admin-stopped one everywhere this
// matters: out of "Currently applying", into "Previously applied", and no longer counted
// as busy for this customer's queue.
test('a submitted run is excluded from the unclosed list and included in the closed list', () => {
  const { id } = makeRun('waiting');
  runs.updateRun(id, { status: 'submitted' });
  assert.ok(!runs.listUnclosedRuns().some((run) => run.id === id), 'should no longer show as currently applying');
  assert.ok(runs.listClosedRuns().some((run) => run.id === id), 'should show as previously applied');
});

test('a submitted run does not count as a busy run for its customer\'s queue', () => {
  const { id, email } = makeRun('waiting');
  runs.updateRun(id, { status: 'submitted' });
  assert.equal(runs.hasBusyRunForEmail(email), false);
});

test('captureRunScreenshotNow moves an error-status run to submitted once it confirms a real submission', async () => {
  const { id } = makeRun('error');
  const cli = () => ({
    status: 0,
    stdout: `### Result\n${JSON.stringify({ image: png.toString('base64'), host: 'boards.greenhouse.io', confirmed: true })}`,
  });
  const result = await captureRunScreenshotNow(adminUser, id, cli);
  assert.equal(result.confirmed, true);
  assert.equal(runs.getRunById(id).status, 'submitted');
});

test('captureRunScreenshotNow leaves the run\'s status alone when the capture is not a confirmed submission', async () => {
  const { id } = makeRun('needs_input');
  const cli = () => ({
    status: 0,
    stdout: `### Result\n${JSON.stringify({ image: png.toString('base64'), host: 'boards.greenhouse.io', confirmed: false })}`,
  });
  await captureRunScreenshotNow(adminUser, id, cli);
  assert.equal(runs.getRunById(id).status, 'needs_input');
});

// The "I submitted this myself" button: a direct human assertion, not an inference -- it
// must mark the run submitted and save the screenshot as proof even when the embedded text
// check reports 'confirmed: false' (e.g. the page shows generic "application received"
// wording our own detection doesn't recognize, or no wording at all), since the admin
// already knows for a fact it's done. No vision call should be needed either.
test('markRunSubmittedForRun marks the run submitted regardless of what the automatic check would have concluded', async () => {
  const { id } = makeRun('waiting');
  const cli = () => ({
    status: 0,
    stdout: `### Result\n${JSON.stringify({ image: png.toString('base64'), host: 'boards.greenhouse.io', confirmed: false })}`,
  });
  const result = await markRunSubmittedForRun(adminUser, id, cli);
  assert.equal(result.confirmed, true);
  assert.equal(runs.getRunById(id).status, 'submitted');
});

test('markRunSubmittedForRun rejects a run with no open browser tab', async () => {
  // Built directly rather than via makeRun, which always sets tab_index -- this run has
  // never opened a tab at all.
  const { saveJobLink } = await import('../src/services/jobLinkService.js');
  const linked = saveJobLink(adminUser, { url: `https://boards.greenhouse.io/submitted-status/jobs/${Math.random()}` });
  const run = runs.insertRun({ job_url: linked.url, email: 'no-tab@example.test', batch_session: 'submitted-session' });
  const cli = () => ({ status: 0, stdout: '' });
  await assert.rejects(() => markRunSubmittedForRun(adminUser, run.id, cli), /no open browser tab/i);
});

test('markRunSubmittedForRun requires admin', async () => {
  const { id } = makeRun('waiting');
  const cli = () => ({
    status: 0,
    stdout: `### Result\n${JSON.stringify({ image: png.toString('base64'), host: 'boards.greenhouse.io', confirmed: false })}`,
  });
  await assert.rejects(() => markRunSubmittedForRun({ role: 'customer' }, id, cli));
});

test('markRunSubmittedForRun 404s on a missing run', async () => {
  const cli = () => ({ status: 0, stdout: '' });
  await assert.rejects(() => markRunSubmittedForRun(adminUser, 999999, cli), /not found/i);
});
