import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-focus-run-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { insertRun, updateRun } = await import('../src/models/applyRunModel.js');
const { focusRun } = await import('../src/services/applyRunService.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { saveProfile } = await import('../src/services/profileService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');

initDatabase();
const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };

const resumePath = path.join(tmpRoot, 'resume.docx');
fs.writeFileSync(resumePath, 'Example resume');
saveProfile('focus-customer@example.test', {
  name: 'Focus Customer', first_name: 'Focus', last_name: 'Customer', preferred_name: 'Focus',
  phone: '555-0100', default_resume: resumePath, country: 'United States', location: 'Chicago, IL',
});

function makeRun(status = 'waiting') {
  const job = saveJobLink(adminUser, { url: `https://boards.greenhouse.io/focus-run/jobs/${Math.random()}` });
  const run = insertRun({ job_url: job.url, email: 'focus-customer@example.test', batch_session: 'focus-session' });
  updateRun(run.id, { status, tab_index: 0 });
  return run.id;
}

// focusRun's default ensureMonitor forks a real, detached OS process -- every test below
// injects a no-op instead so running this file never leaves orphaned child processes behind.
const noMonitor = () => {};

// Confirmed live: focusRun used to index straight into page.context().pages() by a
// stale positional tab_index and silently no-op (via `?.bringToFront()`) once it drifted
// -- "Open in Chrome" looked completely dead with no error at all. It now identifies the
// tab the same tag-aware way screenshots/recovery already do, via applicationProofTab,
// which playwright-cli's run-code receives as a stringified function -- the mock below
// never actually executes that script, so these tests only cover the service's own
// request/response contract (what it sends, what it does with a success/failure
// response), not applicationProofTab's own matching logic (already covered elsewhere).
// This customer has a resume on file, so focusRun's clearPendingFileChoosers runs first --
// the mock mirrors playwright-cli's real contract: an `upload` call with nothing pending
// reports "no related modal state" immediately, so the loop breaks after exactly one call
// before the real run-code command goes out.
test('focusRun sends a run-code command scoped to this run\'s own batch session', () => {
  const id = makeRun();
  const calls = [];
  const cli = (args) => {
    calls.push(args);
    if (args.includes('upload')) return { stdout: 'can only be used when there is related modal state present', status: 1 };
    return { stdout: '### Result\n{"ok":true}', status: 0 };
  };
  const result = focusRun(adminUser, id, cli, noMonitor);
  assert.deepEqual(result, { ok: true });
  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes('upload'));
  const call = calls[1];
  assert.ok(call.includes('-s=focus-session'));
  assert.ok(call.includes('run-code'));
});

// Confirmed live: the background screenshot worker a run started with dies silently on
// any backend restart, with nothing to bring it back -- an admin clicking "Open in Chrome"
// is exactly the moment to make sure it's running again before they review or submit.
test('focusRun re-ensures the screenshot monitor for this run', () => {
  const id = makeRun();
  const cli = () => ({ stdout: '### Result\n{"ok":true}', status: 0 });
  const ensured = [];
  focusRun(adminUser, id, cli, (runId) => ensured.push(runId));
  assert.deepEqual(ensured, [id]);
});

// Confirmed live against the real stuck job (run 323): a pending file chooser left behind
// by an earlier, never-finished attach attempt blocks EVERY run-code call on that whole
// session outright -- clearPendingFileChoosers must actually clear it (by uploading this
// customer's own resume) before the tab-focus script can run at all.
test('focusRun clears a pending file chooser left on the session before focusing the tab', () => {
  const id = makeRun();
  const calls = [];
  let pending = true;
  const cli = (args) => {
    calls.push(args);
    if (args.includes('upload')) {
      if (pending) { pending = false; return { stdout: 'Uploaded', status: 0 }; }
      return { stdout: 'can only be used when there is related modal state present', status: 1 };
    }
    return { stdout: '### Result\n{"ok":true}', status: 0 };
  };
  const result = focusRun(adminUser, id, cli, noMonitor);
  assert.deepEqual(result, { ok: true });
  const uploadCalls = calls.filter((args) => args.includes('upload'));
  assert.equal(uploadCalls.length, 2, 'clears the pending chooser, then confirms nothing is left pending');
  assert.ok(uploadCalls[0].some((arg) => arg.includes('resume.docx')));
  assert.ok(calls[calls.length - 1].includes('run-code'));
});

test('focusRun reports a clear error when no matching tab is found, instead of silently doing nothing', () => {
  const id = makeRun();
  const cli = (args) => {
    if (args.includes('upload')) return { stdout: 'can only be used when there is related modal state present', status: 1 };
    return { stdout: '### Error\nNo matching tab is available', status: 1 };
  };
  assert.throws(() => focusRun(adminUser, id, cli, noMonitor), /tab.*closed|closed.*tab|could not find/i);
});

test('focusRun rejects a run with no open browser tab', () => {
  const job = saveJobLink(adminUser, { url: `https://boards.greenhouse.io/focus-run/jobs/${Math.random()}` });
  // No tab_index set (stays null, same as a run that's never actually opened a tab).
  const run = insertRun({ job_url: job.url, email: 'focus-customer@example.test', batch_session: 'focus-session' });
  const cli = () => ({ stdout: '', status: 0 });
  assert.throws(() => focusRun(adminUser, run.id, cli, noMonitor), /no open browser tab/i);
});

test('focusRun requires admin', () => {
  const id = makeRun();
  const cli = () => ({ stdout: '### Result\n{"ok":true}', status: 0 });
  assert.throws(() => focusRun({ role: 'customer' }, id, cli, noMonitor));
});

test('focusRun 404s on a missing run', () => {
  const cli = () => ({ stdout: '', status: 0 });
  assert.throws(() => focusRun(adminUser, 999999, cli, noMonitor), /not found/i);
});
