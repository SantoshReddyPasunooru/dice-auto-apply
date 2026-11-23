import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-capture-screenshot-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { insertRun, updateRun } = await import('../src/models/applyRunModel.js');
const { captureRunScreenshotNow } = await import('../src/services/applyRunService.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');

initDatabase();
const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFioAAAAASUVORK5CYII=', 'base64');

function makeRun(status = 'waiting', { host = 'example.com' } = {}) {
  const job = saveJobLink(adminUser, { url: `https://${host}/jobs/${Math.random()}` });
  const run = insertRun({ job_url: job.url, email: 'capture-customer@example.test', batch_session: 'capture-session' });
  updateRun(run.id, { status, tab_index: 0 });
  return run.id;
}

function mockCli({ host = 'example.com', confirmed = false } = {}) {
  return () => ({
    status: 0,
    stdout: `### Result\n${JSON.stringify({ image: png.toString('base64'), host, confirmed })}`,
  });
}

// On-demand version of the background screenshot tick -- most useful right after a human
// submits by hand, so the real confirmation page gets captured now instead of whatever the
// last automatic ~10s poll happened to catch.
test('captureRunScreenshotNow captures a screenshot on demand', async () => {
  const id = makeRun();
  const result = await captureRunScreenshotNow(adminUser, id, mockCli());
  assert.equal(result.captured, true);
});

test('captureRunScreenshotNow reports confirmed when the page reads as a real submission for this job', async () => {
  const id = makeRun('waiting', { host: 'boards.greenhouse.io' });
  const result = await captureRunScreenshotNow(adminUser, id, mockCli({ host: 'boards.greenhouse.io', confirmed: true }));
  assert.equal(result.confirmed, true);
});

// Confirmed live (Artefact/Greenhouse, run in 'error' after our own automation had already
// given up on it): a human submitted it by hand anyway and landed on a real "Thank you for
// applying" page, but the automatic background tick's status gate (only 'waiting'/
// 'needs_input') made the on-demand button report it as unconfirmed too, even though the
// page was genuinely a submission confirmation. This is a deliberate human click -- it
// should recognize a real confirmation regardless of the run's own status label.
test('captureRunScreenshotNow recognizes a real submission even when the run\'s own status is "error"', async () => {
  const id = makeRun('error', { host: 'job-boards.greenhouse.io' });
  const result = await captureRunScreenshotNow(adminUser, id, mockCli({ host: 'job-boards.greenhouse.io', confirmed: true }));
  assert.equal(result.confirmed, true);
});

test('captureRunScreenshotNow rejects a run with no open browser tab', async () => {
  const job = saveJobLink(adminUser, { url: `https://example.com/jobs/${Math.random()}` });
  const run = insertRun({ job_url: job.url, email: 'capture-customer@example.test', batch_session: 'capture-session' });
  await assert.rejects(() => captureRunScreenshotNow(adminUser, run.id, mockCli()), /no open browser tab/i);
});

test('captureRunScreenshotNow surfaces a clear error when the capture itself fails', async () => {
  const id = makeRun();
  const cli = () => ({ status: 1, stdout: '### Error\nNo matching employer tab is available' });
  await assert.rejects(() => captureRunScreenshotNow(adminUser, id, cli), /could not capture/i);
});

test('captureRunScreenshotNow requires admin', async () => {
  const id = makeRun();
  await assert.rejects(() => captureRunScreenshotNow({ role: 'customer' }, id, mockCli()));
});

test('captureRunScreenshotNow 404s on a missing run', async () => {
  await assert.rejects(() => captureRunScreenshotNow(adminUser, 999999, mockCli()), /not found/i);
});
