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
const { captureRunScreenshotNow, captureAllTabScreenshots } = await import('../src/services/applyRunService.js');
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

// Backstop for a network-blocking route left stuck by a probeSubmit cleanup that lost
// its lock race (see playbook-fill.test.js): every screenshot tick also clears any
// leftover route on the run's tab, so a block doesn't survive the whole human
// review/captcha-solve window and silently eat the eventual real Submit click.
test('captureRunScreenshotNow also clears any stuck network-blocking route on the tab', async () => {
  const id = makeRun();
  const calls = [];
  const cli = (args) => {
    calls.push(args);
    return mockCli()();
  };
  await captureRunScreenshotNow(adminUser, id, cli);
  assert.ok(calls.some((args) => args.some((arg) => arg.includes('page.unroute'))));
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

function makeRunFor(email, status = 'waiting', { host = 'example.com', tabIndex = 0 } = {}) {
  const job = saveJobLink(adminUser, { url: `https://${host}/jobs/${Math.random()}` });
  const run = insertRun({ job_url: job.url, email, batch_session: `${email}-session` });
  updateRun(run.id, { status, tab_index: tabIndex });
  return run.id;
}

// "Capture screenshots" on the Dashboard: one click to force-capture every open tab in a
// customer's shared Chrome window at once, built for Reports -- its evidence pack is only
// as complete as whichever jobs actually have a saved proof screenshot.
test('captureAllTabScreenshots captures every open-tab run for this customer in one call', async () => {
  const email = 'capture-all-a@example.test';
  makeRunFor(email, 'waiting');
  makeRunFor(email, 'needs_input');
  const result = await captureAllTabScreenshots(adminUser, email, mockCli());
  assert.equal(result.total, 2);
  assert.equal(result.captured, 2);
});

test('captureAllTabScreenshots only touches the requested customer\'s own runs', async () => {
  const email = 'capture-all-b@example.test';
  const otherEmail = 'capture-all-c@example.test';
  makeRunFor(email, 'waiting');
  makeRunFor(otherEmail, 'waiting');
  makeRunFor(otherEmail, 'needs_input');
  const result = await captureAllTabScreenshots(adminUser, email, mockCli());
  assert.equal(result.total, 1, 'should not count another customer\'s runs');
});

// A run with no batch_session/tab_index has no tab to capture at all (e.g. a queued job
// that never opened a browser) -- it should be skipped, not attempted and reported as a
// failure.
test('captureAllTabScreenshots skips runs with no open browser tab', async () => {
  const email = 'capture-all-d@example.test';
  makeRunFor(email, 'waiting');
  const job = saveJobLink(adminUser, { url: `https://example.com/jobs/${Math.random()}` });
  insertRun({ job_url: job.url, email, batch_session: null });
  const result = await captureAllTabScreenshots(adminUser, email, mockCli());
  assert.equal(result.total, 1);
});

test('captureAllTabScreenshots reports how many captures confirmed a real submission', async () => {
  const email = 'capture-all-e@example.test';
  makeRunFor(email, 'waiting', { host: 'boards.greenhouse.io' });
  makeRunFor(email, 'needs_input', { host: 'boards.greenhouse.io' });
  const result = await captureAllTabScreenshots(adminUser, email, mockCli({ host: 'boards.greenhouse.io', confirmed: true }));
  assert.equal(result.confirmed, 2);
});

test('captureAllTabScreenshots requires a customer to be specified', async () => {
  await assert.rejects(() => captureAllTabScreenshots(adminUser, '', mockCli()), /pick a customer/i);
});

test('captureAllTabScreenshots requires admin', async () => {
  await assert.rejects(() => captureAllTabScreenshots({ role: 'customer' }, 'capture-all-a@example.test', mockCli()));
});
