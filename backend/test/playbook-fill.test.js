import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyPlaybookFields, fillFromPlaybook, findAttachButton, parsePlaybookAnswers, probeSubmit } from '../src/services/playbookFill.js';

const SNAPSHOT = `
- textbox "First Name" [ref=e120]
- textbox "Last Name" [ref=e125]
- textbox "Preferred First Name" [ref=e130]
- textbox "Email" [ref=e135]
- textbox "Phone" [ref=e159]
- button "Attach" [ref=e167]
- textbox "LinkedIn Profile" [ref=e276]
`;

const PLAYBOOK = [
  'First Name* - Santosh',
  'Last Name* - Reddy',
  'Email* - owner@example.com',
  'Phone - 555-0100',
  'Resume - attach - /tmp/resume.docx',
  'LinkedIn Profile* - https://www.linkedin.com/in/santosh',
  '4. Submit the application and save the screenshot',
].join('\n');

test('playbook answers skip open/submit lines and keep field values', () => {
  const answers = parsePlaybookAnswers(PLAYBOOK);
  assert.deepEqual(answers.map((row) => row.label), [
    'First Name',
    'Last Name',
    'Email',
    'Phone',
    'Resume',
    'LinkedIn Profile',
  ]);
  assert.equal(answers[0].value, 'Santosh');
  assert.equal(answers[4].attach, true);
  assert.equal(answers[4].action, 'attach');
  assert.equal(answers[4].value, '/tmp/resume.docx');
  assert.equal(answers[0].action, 'fill');
});

test('emptyPlaybookFields lists unanswered selects and skips filled, attach, and click lines', () => {
  const gaps = emptyPlaybookFields([
    'Country - select - {{profile.country}}',
    'How did you hear about us? - select -',
    'Location (City) - fill - Austin, Texas, United States',
    'Resume/CV - attach - /tmp/resume.docx',
    'Submit application - click -',
  ].join('\n'));
  assert.deepEqual(gaps.map((row) => row.label), ['Country', 'How did you hear about us?']);
});

test('playbook answers skip empty select lines instead of treating "select -" as the value', () => {
  const answers = parsePlaybookAnswers([
    'Country - select - United States of America',
    'How did you hear about us? - select -',
    'Willingness to relocate - select - ',
  ].join('\n'));
  assert.deepEqual(answers.map((row) => row.label), ['Country']);
  assert.equal(answers[0].value, 'United States of America');
  assert.equal(answers[0].action, 'select');
});

test('probeSubmit blocks form submit, clicks Submit, and returns remaining required fields', () => {
  const calls = [];
  const after = [
    SNAPSHOT.trim(),
    '- combobox "Gender" [ref=e400]: Select...',
    '- generic [ref=e401]: This field is required.',
    '- button "Submit application" [ref=e388]',
  ].join('\n');
  const result = probeSubmit({
    session: 'chime-1',
    run: (args) => {
      calls.push(args);
      if (args.includes('snapshot')) {
        return { stdout: calls.some((row) => row.includes('click')) ? after : `${SNAPSHOT}\n- button "Submit application" [ref=e388]` };
      }
      return { stdout: 'ok' };
    },
  });
  const block = calls.findIndex((args) => args.some((arg) => arg.includes('addEventListener')));
  const click = calls.findIndex((args) => args.includes('click') && args.includes('e388'));
  const unblock = calls.findIndex((args) =>
    args.some((arg) => arg.includes('companyApplySubmitProbe?.abort()') && arg.includes('page.unroute')));
  assert.ok(block >= 0 && block < click && click < unblock);
  assert.ok(result.remaining.some((row) => row.label === 'Gender'));
});

// Confirmed live (Hearst/Greenhouse): a real application got submitted for real through
// this exact probe click. preventDefault() on the DOM 'submit' event -- the ONLY guard
// before this fix -- does nothing when a job board's Submit button fires a fetch()/XHR
// call directly from its own onClick handler, with no native form submission for that
// listener to ever catch. The fix blocks every non-GET network request for the life of
// the click instead, which is the one thing every submission mechanism actually shares.
test('probeSubmit also blocks the real network request around the click, not just the DOM submit event', () => {
  const calls = [];
  probeSubmit({
    session: 'chime-1',
    run: (args) => {
      calls.push(args);
      if (args.includes('snapshot')) return { stdout: `${SNAPSHOT}\n- button "Submit application" [ref=e388]` };
      return { stdout: 'ok' };
    },
  });
  const routeOn = calls.findIndex((args) => args.some((arg) => arg.includes('page.route') && arg.includes("route.abort('failed')")));
  const click = calls.findIndex((args) => args.includes('click') && args.includes('e388'));
  const routeOff = calls.findIndex((args) => args.some((arg) => arg.includes('page.unroute')) && calls.indexOf(args) > routeOn);
  assert.ok(routeOn >= 0, 'a network-level route guard must be installed before the click');
  assert.ok(routeOn < click, 'the route guard must be installed before the click, not after');
  assert.ok(routeOff > click, 'the route guard must stay installed through the click and only be removed afterward');
});

// Confirmed live (multiple Lever postings, after a captcha solve): splitting the abort
// and the unroute into two separate CLI calls meant each one independently competed for
// the per-session lock against the background screenshot poller. When the first call lost
// that race and threw, the second -- the only thing that actually removes the network
// block -- never ran, leaving it stuck on the page indefinitely and silently eating the
// real Submit click once a human later solved the captcha. One call closes that race.
test('probeSubmit cleans up the abort and the network unroute in a single call, not two', () => {
  const calls = [];
  probeSubmit({
    session: 'chime-1',
    run: (args) => {
      calls.push(args);
      if (args.includes('snapshot')) return { stdout: `${SNAPSHOT}\n- button "Submit application" [ref=e388]` };
      return { stdout: 'ok' };
    },
  });
  const click = calls.findIndex((args) => args.includes('click') && args.includes('e388'));
  const cleanup = calls.filter((args, index) => index > click &&
    args.some((arg) => arg.includes('companyApplySubmitProbe?.abort()') || arg.includes('page.unroute')));
  assert.equal(cleanup.length, 1, 'the abort and the unroute must happen in one CLI call so neither can be skipped by the other losing a lock race');
  assert.ok(cleanup[0].some((arg) => arg.includes('companyApplySubmitProbe?.abort()') && arg.includes('page.unroute')));
});

test('fillFromPlaybook fills matching snapshot refs and does not submit', () => {
  const calls = [];
  const result = fillFromPlaybook({
    session: 'chime-1',
    playbook: PLAYBOOK,
    run: (args) => {
      calls.push(args);
      if (args.includes('snapshot')) return { stdout: SNAPSHOT };
      return { stdout: 'ok' };
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.filled, [
    'First Name',
    'Last Name',
    'Email',
    'Phone',
    'Resume',
    'LinkedIn Profile',
  ]);
  assert.ok(calls.some((args) => args.includes('fill') && args.includes('e120') && args.includes('Santosh')));
  assert.ok(calls.some((args) => args.includes('fill') && args.includes('e276')));
  assert.ok(calls.some((args) => args.includes('click') && args.includes('e167')));
  assert.ok(calls.some((args) => args.includes('upload') && args.includes('/tmp/resume.docx')));
  assert.equal(calls.some((args) => args.includes('Submit') || args.join(' ').includes('e388')), false);
});

test('uncheck stays uncheck rather than checking the box', () => {
  assert.equal(parsePlaybookAnswers('Consent - uncheck - No')[0].action, 'uncheck');
  const calls = [];
  fillFromPlaybook({ playbook: 'Consent - uncheck - No', tree: '- checkbox "Consent" [ref=e1]', run: (args) => { calls.push(args); return { stdout: '' }; } });
  assert.ok(calls.some((args) => args[0] === 'uncheck'));
});
test('partial answer text is not treated as an exact match', () => {
  const calls = [];
  fillFromPlaybook({ playbook: 'Answer - No', tree: '- textbox "Answer" [ref=e1]: Not specified', run: (args) => { calls.push(args); return { stdout: '' }; } });
  assert.ok(calls.some((args) => args[0] === 'fill' && args[2] === 'No'));
});
test('exact label wins over an earlier similar label', () => {
  const calls = [];
  fillFromPlaybook({ playbook: 'First Name - Correct', tree: '- textbox "Preferred First Name" [ref=e1]\n- textbox "First Name" [ref=e2]', run: (args) => { calls.push(args); return { stdout: '' }; } });
  assert.ok(calls.some((args) => args[0] === 'fill' && args[1] === 'e2'));
});
test('duplicate labels require manual scope instead of filling the wrong row', () => {
  const calls = [];
  const result = fillFromPlaybook({ playbook: 'Start date year - 2024', tree: '- textbox "Start date year" [ref=e1]\n- textbox "Start date year" [ref=e2]', run: (args) => { calls.push(args); return { stdout: '' }; } });
  assert.equal(calls.length, 0);
  assert.ok(result.skipped.includes('Start date year(no-control)'));
});

// Confirmed live: Greenhouse's classic resume widget, a plain "Upload resume" button,
// and an Ashby-style "Choose a file or drop it here" dropzone all trigger the native
// file chooser the same way "Attach" does -- but none of them are named "Attach", so
// findAttachButton previously returned null for all three and nothing was ever clicked.
test('findAttachButton matches a "Choose a File" link and ignores sibling cloud-storage links', () => {
  const tree = [
    '- link "Choose a File" [ref=e1] [cursor=pointer]',
    '- link "Google Drive" [ref=e2] [cursor=pointer]',
    '- link "Dropbox" [ref=e3] [cursor=pointer]',
  ].join('\n');
  const attach = findAttachButton(tree);
  assert.ok(attach, 'should find the local-file trigger');
  assert.equal(attach.name, 'Choose a File');
  assert.equal(attach.role, 'link');
});

test('findAttachButton matches an "Upload resume" button', () => {
  const attach = findAttachButton('- button "Upload resume" [ref=e1] [cursor=pointer]');
  assert.ok(attach);
  assert.equal(attach.name, 'Upload resume');
  assert.equal(attach.role, 'button');
});

test('findAttachButton matches a "Choose a file" dropzone trigger', () => {
  const attach = findAttachButton('- link "Choose a file" [ref=e1] [cursor=pointer]');
  assert.ok(attach);
  assert.equal(attach.name, 'Choose a file');
});

test('findAttachButton still prefers an exact "Attach" button over other candidates', () => {
  const tree = [
    '- button "Upload resume" [ref=e1] [cursor=pointer]',
    '- button "Attach" [ref=e2] [cursor=pointer]',
  ].join('\n');
  assert.equal(findAttachButton(tree).name, 'Attach');
});

// Confirmed live (Nimble Way / Comeet): "Attach Resume" -- arguably more common than bare
// "Attach" -- never matched before, because only the "upload" branch allowed a trailing
// (resume|file|cv) word; "attach" required an exact standalone match. The button looked
// right on screen and nothing errored; the resume just silently never got attached.
test('findAttachButton matches "Attach Resume" and "Attach CV", not just bare "Attach"', () => {
  assert.equal(findAttachButton('- button "Attach Resume" [ref=e1] [cursor=pointer]').name, 'Attach Resume');
  assert.equal(findAttachButton('- button "Attach CV" [ref=e1] [cursor=pointer]').name, 'Attach CV');
  assert.equal(findAttachButton('- link "Attached" [ref=e1] [cursor=pointer]'), null);
});

// Confirmed live (Jobgether, on Lever): the button's accessible name is the field's own
// label plus the visible button text concatenated together, "Resume/CV ✱ ATTACH
// RESUME/CV" -- not a clean "Attach Resume/CV" standing alone. Neither the old ASCII-only
// "*" nor the old trailing-"$" anchor (requiring the asterisk to be the very end of the
// whole name) matched this shape, so the resume silently never attached on this ATS.
test('findAttachButton matches Lever\'s "Resume/CV ✱ ATTACH RESUME/CV" compound button name', () => {
  const tree = [
    '- text: Resume/CV',
    '- generic [ref=e24]: ✱',
    '- link [ref=e26] [cursor=pointer]:',
    '  - generic [ref=e29]: ATTACH RESUME/CV',
    '  - button "Resume/CV ✱ ATTACH RESUME/CV" [ref=e30]',
  ].join('\n');
  const attach = findAttachButton(tree);
  assert.ok(attach, 'the real Resume/CV field button must be found, not silently return null');
  assert.equal(attach.ref, 'e30');
});

// Confirmed live (Clera/Ashby, run 313): the real, required Resume field's own button is
// named after the field label, "Resume*", not "Attach"/"Upload" at all. Ashby ALSO renders
// a completely separate "Autofill from resume" section whose own button genuinely says
// "Upload file" -- that one only pre-fills other fields; it is not the required field. A
// real file chooser opening (via the decoy) made this failure invisible: nothing errored,
// the file just landed in the wrong input and the actual Resume field stayed empty.
test('findAttachButton prefers the real "Resume*" field button over a same-page "Upload file" decoy', () => {
  const tree = [
    '- heading "Autofill from resume" [level=3] [ref=e1]',
    '- paragraph [ref=e2]: Upload your resume here to autofill key application fields.',
    '- button "Upload file" [ref=e3] [cursor=pointer]',
    '- generic [ref=e4]: Resume*',
    '- button "Resume*" [ref=e5]',
  ].join('\n');
  const attach = findAttachButton(tree);
  assert.equal(attach.name, 'Resume*');
  assert.equal(attach.ref, 'e5');
});

test('findAttachButton does not mistake a bare "Resume" validation-summary link for the real field', () => {
  const tree = [
    '- button "Resume" [ref=e1] [cursor=pointer]',
    '- generic [ref=e2]: Resume*',
    '- button "Resume*" [ref=e3]',
  ].join('\n');
  assert.equal(findAttachButton(tree).ref, 'e3');
});

test('findAttachButton returns null when nothing resembles an upload trigger', () => {
  const tree = '- button "Submit" [ref=e1]\n- link "Browse jobs" [ref=e2]';
  assert.equal(findAttachButton(tree), null);
});

// Confirmed live (SmartRecruiters/ELITEBRAIN): the whole dropzone is ONE button whose
// accessible name is the full phrase "Choose a file or drop it here" -- "Choose a file"
// and "or drop it here" are separate sub-label elements INSIDE it, not independent
// clickable things, so the button's own name includes both. An exact-match regex missed
// this entirely (returned null, nothing ever got clicked).
test('findAttachButton matches "Choose a file or drop it here" as a single button', () => {
  const attach = findAttachButton('- button "Choose a file or drop it here" [ref=e44] [cursor=pointer]');
  assert.ok(attach, 'should recognize the dropzone button by its full name');
  assert.equal(attach.name, 'Choose a file or drop it here');
  assert.equal(attach.role, 'button');
});

test('fillFromPlaybook clicks the matched "Choose a File" link, not Google Drive/Dropbox, for an attach line', () => {
  const tree = [
    '- link "Choose a File" [ref=e1] [cursor=pointer]',
    '- link "Google Drive" [ref=e2] [cursor=pointer]',
    '- link "Dropbox" [ref=e3] [cursor=pointer]',
    // waitForForm (called again after the upload resolves) retries until a real form
    // control shows up -- this keeps the post-upload re-snapshot instant in the test.
    '- textbox "Email" [ref=e50]',
    '- button "Submit" [ref=e99]',
  ].join('\n');
  const calls = [];
  const mockRun = (args) => {
    calls.push(args);
    if (args.includes('run-code')) {
      return { stdout: `### Result\n${JSON.stringify({ failed: [], pendingUploads: [{ label: 'Resume/CV', value: '/tmp/resume.pdf' }] })}` };
    }
    if (args.includes('upload')) return { stdout: 'uploaded' };
    if (args.includes('snapshot')) return { stdout: tree };
    return { stdout: '' };
  };
  const result = fillFromPlaybook({ session: 'attach-test', playbook: 'Resume/CV - attach - /tmp/resume.pdf', tree, run: mockRun });
  assert.ok(result.filled.includes('Resume/CV'), 'resume attach should be reported as filled');
  const runCodeCall = calls.find((args) => args.includes('run-code'));
  assert.ok(runCodeCall, 'should have issued a run-code call');
  const script = runCodeCall[runCodeCall.indexOf('run-code') + 1];
  assert.ok(script.includes('Choose a File'), 'the batch script should target the matched name, not a hardcoded "Attach"');
  assert.ok(calls.some((args) => args.includes('upload')), 'should call the CLI upload command to clear the file chooser');
  // Confirmed live (Clera/Ashby): some ATS platforms expose the raw native
  // <input type="file"> itself as the matched button -- clicking it hangs forever,
  // because a styled dropzone overlay on top of it intercepts the pointer event. The
  // generated script must check for this and use setInputFiles directly instead of
  // clicking, for every attach job, not just ones known in advance to need it.
  assert.ok(script.includes('setInputFiles'), 'the batch script must handle a raw file input without needing a click at all');
});
