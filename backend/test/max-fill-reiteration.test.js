import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-max-fill-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { insertRun, updateRun, getRunById } = await import('../src/models/applyRunModel.js');
const { scanEmptyRequiredFields, scanDomRequiredFields, fillFromPlaybook, parsePlaybookAnswers } = await import('../src/services/playbookFill.js');
const { buildAnswerMap, buildRetryPlaybook } = await import('../src/services/applyRunService.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');

const db = initDatabase();
const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };

// Snapshot helpers for mock runCli.
const FORM_SNAPSHOT = `
- textbox "First Name" [ref=e1]
- textbox "Email" [ref=e2]
- button "Submit" [ref=e99]
`.trim();

const REQUIRED_EMPTY_SNAPSHOT = `
- textbox "Work Authorization" [ref=e5]
- generic [ref=e6]: This field is required.
- button "Submit" [ref=e99]
`.trim();

// ────────────────────────────────────────────────────────────────────────────
// 1. DB schema — fill_passes and leftover_fields survive migration
// ────────────────────────────────────────────────────────────────────────────

test('fill_passes and leftover_fields columns exist on apply_runs', () => {
  const columns = db.prepare('PRAGMA table_info(apply_runs)').all().map((row) => row.name);
  assert.ok(columns.includes('fill_passes'), 'fill_passes column missing');
  assert.ok(columns.includes('leftover_fields'), 'leftover_fields column missing');
});

test('fill_passes defaults to 0 and leftover_fields defaults to null', () => {
  const job = saveJobLink(adminUser, { url: 'https://maxfill.example.com/job-schema' });
  const run = insertRun({ job_url: job.url, email: 'schema@example.com', name: 'Schema Test' });
  assert.equal(run.fill_passes, 0);
  assert.equal(run.leftover_fields, null);
});

// ────────────────────────────────────────────────────────────────────────────
// 2. updateRun persists fill_passes and leftover_fields
// ────────────────────────────────────────────────────────────────────────────

test('updateRun persists fill_passes', () => {
  const job = saveJobLink(adminUser, { url: 'https://maxfill.example.com/job-passes' });
  const run = insertRun({ job_url: job.url, email: 'passes@example.com', name: 'Passes' });
  updateRun(run.id, { fill_passes: 3 });
  assert.equal(getRunById(run.id).fill_passes, 3);
});

test('updateRun persists leftover_fields as JSON string', () => {
  const job = saveJobLink(adminUser, { url: 'https://maxfill.example.com/job-leftover' });
  const run = insertRun({ job_url: job.url, email: 'leftover@example.com', name: 'Leftover' });
  const fields = ['Work Authorization', 'Sponsorship Required'];
  updateRun(run.id, { leftover_fields: JSON.stringify(fields) });
  const after = getRunById(run.id);
  assert.deepEqual(JSON.parse(after.leftover_fields), fields);
});

test('updateRun can set status needs_input', () => {
  const job = saveJobLink(adminUser, { url: 'https://maxfill.example.com/job-needs-input' });
  const run = insertRun({ job_url: job.url, email: 'ni@example.com', name: 'NI' });
  updateRun(run.id, {
    status: 'needs_input',
    fill_passes: 4,
    leftover_fields: JSON.stringify(['Work Authorization']),
  });
  const after = getRunById(run.id);
  assert.equal(after.status, 'needs_input');
  assert.equal(after.fill_passes, 4);
  assert.equal(JSON.parse(after.leftover_fields)[0], 'Work Authorization');
});

test('updateRun with null leftover_fields clears the column', () => {
  const job = saveJobLink(adminUser, { url: 'https://maxfill.example.com/job-clear' });
  const run = insertRun({ job_url: job.url, email: 'clear@example.com', name: 'Clear' });
  updateRun(run.id, { leftover_fields: '["X"]' });
  updateRun(run.id, { leftover_fields: null });
  assert.equal(getRunById(run.id).leftover_fields, null);
});

// ────────────────────────────────────────────────────────────────────────────
// 3. scanEmptyRequiredFields with mock runCli
// ────────────────────────────────────────────────────────────────────────────

test('scanEmptyRequiredFields returns required-empty labels', () => {
  // After clicking Submit, the snapshot shows "This field is required." under Work Authorization.
  let clickDone = false;
  const mockRun = (args) => {
    if (args.includes('snapshot')) {
      const snap = clickDone ? REQUIRED_EMPTY_SNAPSHOT : FORM_SNAPSHOT;
      return { stdout: snap };
    }
    if (args.includes('click')) clickDone = true;
    return { stdout: '' };
  };
  const result = scanEmptyRequiredFields(mockRun, 'test-session');
  assert.ok(Array.isArray(result.required), 'required should be an array');
  assert.ok(result.required.includes('Work Authorization'), `expected Work Authorization in ${result.required}`);
  assert.ok(Array.isArray(result.all), 'all should be an array');
});

test('scanEmptyRequiredFields returns empty array when all fields are filled', () => {
  const mockRun = (args) => {
    if (args.includes('snapshot')) return { stdout: FORM_SNAPSHOT };
    return { stdout: '' };
  };
  const { required } = scanEmptyRequiredFields(mockRun, 'test-filled-session');
  assert.equal(required.length, 0);
});

// ────────────────────────────────────────────────────────────────────────────
// 4. buildAnswerMap — parses playbook into a label→value Map
// ────────────────────────────────────────────────────────────────────────────

test('buildAnswerMap parses standard playbook lines', () => {
  const playbook = [
    '# Apply: SWE at Acme',
    '1. Open the URL - https://acme.example.com/apply',
    'First Name - Santosh',
    'Email* - santosh@example.com',
    'LinkedIn Profile - https://linkedin.com/in/santosh',
    '4. Submit the application and save the screenshot',
  ].join('\n');
  const map = buildAnswerMap(playbook);
  assert.equal(map.get('first name'), 'Santosh');
  assert.equal(map.get('email'), 'santosh@example.com');
  assert.equal(map.get('linkedin profile'), 'https://linkedin.com/in/santosh');
  assert.ok(!map.has('1. open the url - https://acme.example.com/apply'), 'should not include numbered steps');
});

test('buildAnswerMap normalizes label case and strips trailing punctuation', () => {
  const playbook = 'Work Authorization* - Yes, authorized to work\nSponsorship Required? - No';
  const map = buildAnswerMap(playbook);
  assert.equal(map.get('work authorization'), 'Yes, authorized to work');
  assert.equal(map.get('sponsorship required'), 'No');
});

test('buildAnswerMap with fill/select/check actions', () => {
  const playbook = [
    'Country - select - United States',
    'Agree to terms - check - Yes',
    'Resume/CV - attach - /tmp/resume.docx',
  ].join('\n');
  const map = buildAnswerMap(playbook);
  assert.equal(map.get('country'), 'United States');
  assert.equal(map.get('agree to terms'), 'Yes');
  // Attach lines are also parsed
  assert.equal(map.get('resume/cv'), '/tmp/resume.docx');
});

// ────────────────────────────────────────────────────────────────────────────
// 5. buildRetryPlaybook — produces a playbook consumable by fillFromPlaybook
// ────────────────────────────────────────────────────────────────────────────

test('buildRetryPlaybook produces a playbook that parsePlaybookAnswers can read', () => {
  const retryAnswers = new Map([
    ['Work Authorization', 'Yes, I am authorized'],
    ['Sponsorship Required', 'No'],
  ]);
  const job = { job_url: 'https://acme.example.com/apply', job_title: 'SWE', company: 'Acme' };
  const playbook = buildRetryPlaybook(retryAnswers, job);
  const parsed = parsePlaybookAnswers(playbook);
  const labels = parsed.map((r) => r.label);
  assert.ok(labels.includes('Work Authorization'), `expected Work Authorization in ${labels}`);
  assert.ok(labels.includes('Sponsorship Required'), `expected Sponsorship Required in ${labels}`);
  assert.equal(parsed.find((r) => r.label === 'Work Authorization').value, 'Yes, I am authorized');
  assert.equal(parsed.find((r) => r.label === 'Sponsorship Required').value, 'No');
});

test('buildRetryPlaybook with empty map produces a playbook with no fill lines', () => {
  const playbook = buildRetryPlaybook(new Map(), { job_url: 'https://x.example.com', job_title: 'X', company: 'X' });
  const parsed = parsePlaybookAnswers(playbook);
  assert.equal(parsed.length, 0);
});

test('buildRetryPlaybook playbook can be consumed by fillFromPlaybook without error', () => {
  const retryAnswers = new Map([['First Name', 'Test']]);
  const job = { job_url: 'https://acme.example.com', job_title: 'Dev', company: 'Acme' };
  const playbook = buildRetryPlaybook(retryAnswers, job);
  const calls = [];
  const mockRun = (args) => {
    calls.push(args);
    if (args.includes('snapshot')) return { stdout: FORM_SNAPSHOT };
    return { stdout: '' };
  };
  // Should not throw
  assert.doesNotThrow(() => fillFromPlaybook({ session: 'retry-test', playbook, run: mockRun }));
});

// ────────────────────────────────────────────────────────────────────────────
// 6. Timing miss classification (storedAnswers.has vs doesn't have)
// ────────────────────────────────────────────────────────────────────────────

test('buildAnswerMap timing-miss check: label present in map when in playbook', () => {
  const playbook = 'Work Authorization - Yes\nFirst Name - Santosh';
  const map = buildAnswerMap(playbook);
  // Timing miss: label is in the map (answer was stored but field didn't fill)
  assert.ok(map.has('work authorization'), 'timing miss field should be in map');
  // Answer gap: label not in map (no stored answer)
  assert.ok(!map.has('how did you hear about us'), 'gap field should not be in map');
});

// ────────────────────────────────────────────────────────────────────────────
// 7. apply_runs schema migration: columns survive on existing DB
// ────────────────────────────────────────────────────────────────────────────

test('fill_passes column has correct NOT NULL DEFAULT 0 definition', () => {
  const col = db.prepare('PRAGMA table_info(apply_runs)').all().find((row) => row.name === 'fill_passes');
  assert.ok(col, 'fill_passes column should exist');
  assert.equal(Number(col.dflt_value), 0);
  assert.equal(col.notnull, 1);
});

test('leftover_fields column is nullable TEXT', () => {
  const col = db.prepare('PRAGMA table_info(apply_runs)').all().find((row) => row.name === 'leftover_fields');
  assert.ok(col, 'leftover_fields column should exist');
  assert.equal(col.notnull, 0);
});

// ────────────────────────────────────────────────────────────────────────────
// 8. fillFromPlaybook — role-aware command selection
// ────────────────────────────────────────────────────────────────────────────

const COMBOBOX_SNAPSHOT = `
- combobox "Work Authorization" [ref=c1]: Select...
- combobox "Location (City)" [ref=c2]
- textbox "LinkedIn URL" [ref=t1]
- button "Submit" [ref=e99]
`.trim();

test('fillFromPlaybook uses click+type+Enter for combobox (React Select) fields', () => {
  // React Select comboboxes must not use `select` (returns status 0 silently without filling).
  // Instead: click to open → type to filter → Enter to confirm.
  const playbook = 'Work Authorization - Yes, authorized to work in the US\nLinkedIn URL - https://linkedin.com/in/test';
  const calls = [];
  const mockRun = (args) => {
    calls.push([...args]);
    if (args.includes('snapshot')) return { stdout: COMBOBOX_SNAPSHOT };
    return { stdout: '', status: 0 };
  };
  fillFromPlaybook({ session: 'cb-test', playbook, run: mockRun });
  // Should NOT use `select` for combobox (unreliable for React Select)
  const selectCalls = calls.filter((a) => a.includes('select') && !a.some((s) => s.startsWith('-s=')));
  assert.equal(selectCalls.length, 0, 'should NOT use select command for React Select combobox');
  // Must click to open the dropdown
  const clickCalls = calls.filter((a) => a.includes('click') && a.includes('c1'));
  assert.ok(clickCalls.length > 0, 'should click the combobox ref c1 to open it');
  // Must type the value to filter options (no ref — type is global, targets focused element)
  const typeCalls = calls.filter((a) => a.includes('type') && a.includes('Yes, authorized to work in the US'));
  assert.ok(typeCalls.length > 0, 'should type the value to filter options');
  assert.ok(!typeCalls[0].includes('c1'), 'type should NOT include the ref (type is global, no target)');
  // Must press Enter to confirm
  const enterCalls = calls.filter((a) => a.includes('press') && a.includes('Enter'));
  assert.ok(enterCalls.length > 0, 'should press Enter to confirm selection');
});

test('fillFromPlaybook clicks Toggle flyout button instead of combobox ref when flyout button is present', () => {
  // Greenhouse React Select comboboxes that are empty/invalid don't open when clicked directly;
  // clicking the adjacent "Toggle flyout" button reliably opens the dropdown.
  const snapshotWithFlyout = [
    '- combobox "Are you legally authorized to work?" [invalid] [ref=wa1]',
    '- button "Toggle flyout" [ref=tf1] [cursor=pointer]',
    '- textbox [aria-hidden]',
    '- button "Submit" [ref=e99]',
  ].join('\n');
  const calls = [];
  const mockRun = (args) => {
    calls.push([...args]);
    if (args.includes('snapshot')) return { stdout: snapshotWithFlyout };
    return { stdout: '', status: 0 };
  };
  const playbook = 'Are you legally authorized to work? - select - Yes';
  fillFromPlaybook({ session: 'flyout-test', playbook, run: mockRun });
  // Should click the Toggle flyout button (tf1), NOT the combobox ref (wa1)
  const clickCalls = calls.filter((a) => a.includes('click'));
  assert.ok(clickCalls.some((a) => a.includes('tf1')), 'should click the Toggle flyout button tf1');
  assert.ok(!clickCalls.some((a) => a.includes('wa1')), 'should NOT click combobox ref wa1 when flyout is present');
  // Must still type the value and press Enter
  const typeCalls = calls.filter((a) => a.includes('type') && a.includes('Yes'));
  assert.ok(typeCalls.length > 0, 'should type the value to filter options');
  const enterCalls = calls.filter((a) => a.includes('press') && a.includes('Enter'));
  assert.ok(enterCalls.length > 0, 'should press Enter to confirm selection');
});

test('fillFromPlaybook uses fill command for textbox fields', () => {
  const playbook = 'LinkedIn URL - https://linkedin.com/in/test';
  const calls = [];
  const mockRun = (args) => {
    calls.push([...args]);
    if (args.includes('snapshot')) return { stdout: COMBOBOX_SNAPSHOT };
    return { stdout: '', status: 0 };
  };
  fillFromPlaybook({ session: 'tb-test', playbook, run: mockRun });
  const fillCalls = calls.filter((a) => a.includes('fill'));
  assert.ok(fillCalls.length > 0, 'should have called fill for textbox');
  const fillArgs = fillCalls[0];
  assert.ok(fillArgs.includes('t1'), 'fill should target textbox ref t1');
});

test('fillFromPlaybook uses type+ArrowDown+Enter for Location (City) autocomplete', () => {
  const playbook = 'Location (City) - Austin';
  const calls = [];
  const mockRun = (args) => {
    calls.push([...args]);
    if (args.includes('snapshot')) return { stdout: COMBOBOX_SNAPSHOT };
    return { stdout: '', status: 0 };
  };
  fillFromPlaybook({ session: 'loc-test', playbook, run: mockRun });
  // click must come first to focus the field
  const clickCalls = calls.filter((a) => a.includes('click') && a.includes('c2'));
  assert.ok(clickCalls.length > 0, 'should click the location ref to focus it');
  // type is global (no ref) — it types into the currently focused element
  const typeCalls = calls.filter((a) => a.includes('type') && a.includes('Austin'));
  assert.ok(typeCalls.length > 0, 'type call should contain the city value');
  const typeArgs = typeCalls[0];
  assert.ok(!typeArgs.includes('c2'), 'type should NOT include the ref (type is global)');
  const arrowDown = calls.some((a) => a.includes('press') && a.includes('ArrowDown'));
  assert.ok(arrowDown, 'should press ArrowDown after typing');
  const enter = calls.some((a) => a.includes('press') && a.includes('Enter'));
  assert.ok(enter, 'should press Enter to confirm autocomplete selection');
});

test('fillFromPlaybook uses check command for check action', () => {
  const snapshot = `
- checkbox "I agree to the terms" [ref=chk1]
- button "Submit" [ref=e99]
`.trim();
  const playbook = 'I agree to the terms - check - Yes';
  const calls = [];
  const mockRun = (args) => {
    calls.push([...args]);
    if (args.includes('snapshot')) return { stdout: snapshot };
    return { stdout: '', status: 0 };
  };
  fillFromPlaybook({ session: 'chk-test', playbook, run: mockRun });
  const checkCalls = calls.filter((a) => a.includes('check'));
  assert.ok(checkCalls.length > 0, 'should have called check for checkbox');
  assert.ok(checkCalls[0].includes('chk1'), 'check should target checkbox ref chk1');
});

// ────────────────────────────────────────────────────────────────────────────
// 9. scanDomRequiredFields — parses eval output
// ────────────────────────────────────────────────────────────────────────────

test('scanDomRequiredFields returns empty array when eval output is empty', () => {
  const mockRun = () => ({ stdout: '', status: 0 });
  const result = scanDomRequiredFields(mockRun, 'test-dom');
  assert.deepEqual(result, []);
});

test('scanDomRequiredFields parses a JSON array from eval stdout', () => {
  const domData = [
    { label: 'Work Authorization', type: 'react-select', options: [] },
    { label: 'How did you hear about this job', type: 'react-select', options: [] },
  ];
  const mockRun = (args) => {
    if (args.includes('eval')) return { stdout: JSON.stringify(domData), status: 0 };
    return { stdout: '', status: 0 };
  };
  const result = scanDomRequiredFields(mockRun, 'test-dom-parse');
  assert.equal(result.length, 2);
  assert.equal(result[0].label, 'Work Authorization');
  assert.equal(result[0].type, 'react-select');
});

test('scanDomRequiredFields tolerates playwright-cli page-status wrapper around JSON', () => {
  const domData = [{ label: 'Sponsorship', type: 'text', options: [] }];
  // Simulate playwright-cli output with page status headers
  const wrappedOutput = `### Page\n- Page URL: https://example.com/apply\n### Result\n${JSON.stringify(domData)}`;
  const mockRun = (args) => {
    if (args.includes('eval')) return { stdout: wrappedOutput, status: 0 };
    return { stdout: '', status: 0 };
  };
  const result = scanDomRequiredFields(mockRun, 'test-dom-wrap');
  assert.equal(result.length, 1);
  assert.equal(result[0].label, 'Sponsorship');
});

test('scanDomRequiredFields returns empty array on JSON parse error', () => {
  const mockRun = (args) => {
    if (args.includes('eval')) return { stdout: 'not json at all', status: 0 };
    return { stdout: '', status: 0 };
  };
  const result = scanDomRequiredFields(mockRun, 'test-dom-err');
  assert.deepEqual(result, []);
});

// ────────────────────────────────────────────────────────────────────────────
// 10. fillFromPlaybook — already-filled fields are not re-filled
// ────────────────────────────────────────────────────────────────────────────

test('fillFromPlaybook skips a field that already has a value in the snapshot', () => {
  // Tree shows Country combobox already has a value ("United States")
  const treeWithValue = [
    '- combobox "Country" [ref=c1]: United States',
    '- textbox "City" [ref=c2]',
    '- button "Submit" [ref=e99]',
  ].join('\n');

  const calls = [];
  const mockRun = (args) => { calls.push(args); return { stdout: treeWithValue, status: 0 }; };

  const playbook = [
    '# Apply: Test Job at Acme',
    '1. Open the URL - https://example.com/apply',
    'Country - select - United States',
    'City - fill - Austin',
  ].join('\n');

  const result = fillFromPlaybook({ session: 'test-already-filled', playbook, run: mockRun, tree: treeWithValue });

  assert.ok(result.filled.includes('City'), 'City (empty) should be filled');
  assert.ok(!result.filled.includes('Country'), 'Country (already filled) should not be re-filled');
  assert.ok(result.skipped.some((s) => s.includes('Country') && s.includes('already-filled')), 'Country should be in skipped as already-filled');

  // No fill/click/type calls targeting Country
  const countryCalls = calls.filter((args) => args.some((a) => String(a).includes('c1')));
  assert.equal(countryCalls.length, 0, 'no playwright-cli commands should target the Country ref');
});

test('fillFromPlaybook re-fills a field that has no current value', () => {
  // Tree shows Phone is empty (no value after the ref)
  const treeEmpty = [
    '- textbox "Phone" [ref=p1]',
    '- button "Submit" [ref=e99]',
  ].join('\n');

  const calls = [];
  const mockRun = (args) => { calls.push(args); return { stdout: '', status: 0 }; };

  const playbook = 'Phone - fill - 555-0100';
  fillFromPlaybook({ session: 'test-refill-empty', playbook, run: mockRun, tree: treeEmpty });

  const fillCalls = calls.filter((args) => args.includes('fill'));
  assert.ok(fillCalls.length > 0, 'fill should be called when the field is empty');
});

test('fillFromPlaybook overwrites a wrong default value (e.g. Airbnb pre-selected Race)', () => {
  // Tree shows Race pre-selected to wrong default "American Indian or Alaskan Native"
  // but we want "Asian" — the code should NOT skip it.
  const treeWrongDefault = [
    '- combobox "Race" [ref=r1]: American Indian or Alaskan Native',
    '- button "Submit" [ref=e99]',
  ].join('\n');

  const calls = [];
  const mockRun = (args) => { calls.push(args); return { stdout: '', status: 0 }; };

  const playbook = 'Race - select - Asian';
  const result = fillFromPlaybook({ session: 'test-wrong-default', playbook, run: mockRun, tree: treeWrongDefault });

  assert.ok(result.filled.includes('Race'), 'Race should be filled (current value is wrong default)');
  assert.ok(!result.skipped.some((s) => s.includes('Race')), 'Race should not be skipped');

  // playwright-cli should have received a click or fill call targeting r1
  const raceCalls = calls.filter((args) => args.some((a) => String(a).includes('r1')));
  assert.ok(raceCalls.length > 0, 'playwright-cli commands should target the Race ref');
});
