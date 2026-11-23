import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-page-attempt-cap-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { insertRun, updateRun, getRunById } = await import('../src/models/applyRunModel.js');
const { checkNeedsInputProgress } = await import('../src/services/applyRunService.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');

initDatabase();
const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };

const PAGE_URL = 'https://acme.example.com/apply/step-2';

function cliReturning(url, labels) {
  const resultLine = JSON.stringify({
    url,
    snapshot: [
      ...labels.map((label, i) => `- text: ${label}*`),
      ...labels.map((label, i) => `- combobox "${label}" [ref=e${i}]`),
      '- button "Submit" [ref=e99]',
    ].join('\n'),
  });
  return () => ({ stdout: `### Result\n${resultLine}` });
}

function newRun(email) {
  const job = saveJobLink(adminUser, { url: `${PAGE_URL}?u=${Math.random()}` });
  const run = insertRun({ job_url: job.url, email, batch_session: 'cap-session' });
  updateRun(run.id, { status: 'needs_input', tab_index: 0 });
  return () => getRunById(run.id);
}

test('a page stuck on the same leftover fields twice gets a third automatic attempt', () => {
  const getRun = newRun('cap-allowed@example.test');

  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization']));
  let run = getRun();
  assert.equal(run.status, 'continuing');
  assert.equal(run.page_attempts, 1);
  updateRun(run.id, { status: 'needs_input', leftover_fields: JSON.stringify(['Work Authorization']) });

  // A flaky scan reports a slightly different (but still non-empty) leftover set on the
  // SAME page -- this is attempt #2, still within budget.
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization', 'Country']));
  run = getRun();
  assert.equal(run.status, 'continuing', 'second attempt on the same page should still be allowed');
  assert.equal(run.page_attempts, 2);
});

test('a page stuck past the attempt cap is handed to a human instead of looping forever', () => {
  const getRun = newRun('cap-tripped@example.test');

  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization']));
  updateRun(getRun().id, { status: 'needs_input', leftover_fields: JSON.stringify(['Work Authorization']) });

  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization', 'Country']));
  updateRun(getRun().id, { status: 'needs_input', leftover_fields: JSON.stringify(['Work Authorization', 'Country']) });

  // Third distinct-looking attempt on the exact same page -- this is where the bot used
  // to keep looping (continuing -> filling -> needs_input) forever.
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization']));
  const run = getRun();
  assert.equal(run.status, 'error', 'the run should stop auto-retrying, not flip back to continuing');
  assert.match(run.error, /Stopped after 2 automatic attempts/);
  assert.equal(run.page_attempts, 3);

  // checkNeedsInputProgress still re-checks 'error' runs -- but with no further change on
  // the same page, it should not keep incrementing or re-trip the cap endlessly.
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization']));
  assert.equal(getRun().page_attempts, 3, 'an unchanged leftover set on the capped page should be a no-op');
});

test('finishing the capped page by hand still resolves it to waiting', () => {
  const getRun = newRun('cap-recovers@example.test');
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization']));
  updateRun(getRun().id, { status: 'needs_input', leftover_fields: JSON.stringify(['Work Authorization']) });
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization', 'Country']));
  updateRun(getRun().id, { status: 'needs_input', leftover_fields: JSON.stringify(['Work Authorization', 'Country']) });
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization']));
  assert.equal(getRun().status, 'error');

  // The admin fills in the remaining field by hand -- the next poll should see no
  // required fields left and resolve to 'waiting' even though the page was capped.
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, []));
  const run = getRun();
  assert.equal(run.status, 'waiting');
  assert.equal(run.leftover_fields, null);
  assert.equal(run.page_attempts, 0, 'a resolved page resets the attempt budget');
});

test('navigating to a genuinely new page resets the attempt budget', () => {
  const getRun = newRun('cap-new-page@example.test');
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization']));
  updateRun(getRun().id, { status: 'needs_input', leftover_fields: JSON.stringify(['Work Authorization']) });
  checkNeedsInputProgress(getRun(), cliReturning(PAGE_URL, ['Work Authorization', 'Country']));
  updateRun(getRun().id, { status: 'needs_input', leftover_fields: JSON.stringify(['Work Authorization', 'Country']) });

  const nextPage = `${PAGE_URL.replace('step-2', 'step-3')}`;
  checkNeedsInputProgress(getRun(), cliReturning(nextPage, ['Veteran Status']));
  const run = getRun();
  assert.equal(run.status, 'continuing', 'a new page should be allowed a fresh attempt, not treated as capped');
  assert.equal(run.page_attempts, 1);
  assert.equal(run.page_url, nextPage);
});
