import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

fs.writeFileSync('/tmp/resume.pdf', 'resume');
import { bestOptionText, comboStartIndex, replayBoundForm, searchTerms } from '../src/services/formReplay.js';

const PLAYBOOK = [
  'Open the URL - https://job-boards.greenhouse.io/chime/jobs/1',
  'First Name* - fill - Santosh',
  'Email* - fill - santo@example.com',
  'Country - select - United States',
  'Resume/CV* - attach - /tmp/resume.pdf',
  'By checking this box, I consent - check - checked',
].join('\n');

function fakePage() {
  const calls = [];
  const page = {
    calls,
    url: () => 'https://boards.greenhouse.io/chime/confirmation',
    title: async () => 'Thank you for applying',
    content: async () => 'Thank you for applying',
    goto: async (url) => { calls.push(['goto', url]); },
    getByLabel: (name) => {
      const loc = {
        fill: async () => {
          throw new Error("strict mode violation: getByLabel resolved to 2 elements");
        },
        first: () => ({
          isVisible: async () => true,
          fill: async (value) => { calls.push(['fill', String(name), value]); },
          click: async () => { calls.push(['click', 'label', String(name)]); },
        }),
        filter: () => loc,
        count: async () => 1,
      };
      return loc;
    },
    getByRole: (role, opts = {}) => {
      const name = String(opts.name || '');
      return {
        click: async () => { calls.push(['click', role, name]); },
        check: async () => { calls.push(['check', name]); },
        count: async () => {
          if (role === 'combobox') return /Country/i.test(name) ? 1 : 0;
          return 1;
        },
        nth: () => ({
          click: async () => { calls.push(['click', role, name]); },
          fill: async () => {},
        }),
        first: () => ({
          click: async () => { calls.push(['click', role, name]); },
          check: async () => { calls.push(['check', name]); },
          isVisible: async () => true,
        }),
      };
    },
    locator: (sel) => ({
      first: () => ({
        setInputFiles: async (value) => { calls.push(['upload', sel, value]); },
        isVisible: async () => true,
      }),
    }),
    waitForURL: async () => {},
  };
  return page;
}

test('replayBoundForm fills, selects, attaches, and submits in one page session', async () => {
  const page = fakePage();
  const progress = [];
  const result = await replayBoundForm({
    playbook: PLAYBOOK,
    headed: true,
    pageFactory: async () => ({ page, close: async () => { page.calls.push(['close']); } }),
    onProgress: (event) => progress.push(event.last_command),
  });
  assert.equal(result.confirmed, true);
  assert.ok(page.calls.some((row) => row[0] === 'goto' && String(row[1]).includes('greenhouse')));
  assert.ok(page.calls.some((row) => row[0] === 'fill' && String(row[1]).includes('First Name') && row[2] === 'Santosh'));
  assert.ok(page.calls.some((row) => row[0] === 'fill' && String(row[1]).includes('Email')));
  assert.ok(page.calls.some((row) => row[0] === 'click' && row[1] === 'combobox'));
  assert.ok(page.calls.some((row) => row[0] === 'click' && row[1] === 'option' && String(row[2]).includes('United States')));
  assert.ok(page.calls.some((row) => row[0] === 'upload' && String(row[2]).includes('resume.pdf')));
  assert.ok(page.calls.some((row) => row[0] === 'check'));
  assert.ok(page.calls.some((row) => row[0] === 'click' && row[1] === 'button' && /submit/i.test(String(row[2]))));
  assert.equal(page.calls.some((row) => row[0] === 'open-cli'), false);
  assert.ok(progress.some((line) => /First Name/i.test(line)));
});

test('teacher live fill of a Greenhouse combobox uses click/select not CLI fill', async () => {
  const page = fakePage();
  page.url = () => 'https://job-boards.greenhouse.io/chime/jobs/1';
  page.title = async () => 'Job Application';
  page.content = async () => 'Apply';
  const result = await replayBoundForm({
    playbook: [
      'Open the URL - https://job-boards.greenhouse.io/chime/jobs/1',
      'Country - select - United States',
    ].join('\n'),
    headed: true,
    submit: false,
    pageFactory: async () => ({ page, close: async () => { page.calls.push(['close']); } }),
  });
  assert.equal(result.confirmed, false);
  assert.ok(page.calls.some((row) => row[0] === 'click' && row[1] === 'combobox'));
  assert.ok(page.calls.some((row) => row[0] === 'click' && row[1] === 'option' && /United States/i.test(String(row[2]))));
  assert.equal(page.calls.some((row) => row[0] === 'fill' && String(row[1]).includes('Country')), false);
  assert.equal(page.calls.some((row) => row[0] === 'open-cli'), false);
  assert.equal(page.calls.some((row) => row[0] === 'click' && row[1] === 'button' && /submit/i.test(String(row[2]))), false);
});

test('replay fills known answers then pauses before submit when required fields remain', async () => {
  const page = fakePage();
  page.url = () => 'https://job-boards.greenhouse.io/chime/jobs/1';
  page.title = async () => 'Job Application';
  page.content = async () => 'Apply';
  page.ariaSnapshot = async () => [
    '- textbox "First Name" [ref=e1]: Santosh',
    '- generic [ref=e2]: Last Name*',
    '- textbox "Last Name" [ref=e3]',
    '- generic [ref=e4]: Country*',
    '- combobox "Country" [ref=e5]',
    '- button "Submit application" [ref=e6]',
  ].join('\n');
  const result = await replayBoundForm({
    playbook: PLAYBOOK,
    headed: true,
    pageFactory: async () => ({ page, close: async () => { page.calls.push(['close']); } }),
  });
  assert.equal(result.confirmed, false);
  assert.ok(page.calls.some((row) => row[0] === 'fill' && String(row[1]).includes('First Name')));
  assert.equal(page.calls.some((row) => row[0] === 'click' && row[1] === 'button' && /submit/i.test(String(row[2]))), false);
  assert.equal(page.calls.some((row) => row[0] === 'close'), false);
  assert.ok(result.remaining.some((row) => row.label === 'Last Name'));
  assert.ok(result.remaining.some((row) => row.label === 'Country'));
});

test('replay probe clicks submit with the form blocked so remaining required fields can render', async () => {
  const page = fakePage();
  page.url = () => 'https://job-boards.greenhouse.io/chime/jobs/1';
  page.title = async () => 'Job Application';
  page.content = async () => 'Apply';
  page.ariaSnapshot = async () => [
    '- generic [ref=e1]: Gender*',
    '- combobox "Gender" [ref=e2]: Select...',
    '- generic [ref=e3]: This field is required.',
    '- generic [ref=e4]: Country*',
    '- combobox "Country" [ref=e5]',
    '- generic [ref=e6]: This field is required.',
    '- button "Submit application" [ref=e7]',
  ].join('\n');
  const result = await replayBoundForm({
    playbook: PLAYBOOK,
    headed: true,
    probe: true,
    pageFactory: async () => ({ page, close: async () => { page.calls.push(['close']); } }),
  });
  assert.equal(result.confirmed, false);
  assert.ok(page.calls.some((row) => row[0] === 'click' && row[1] === 'button' && /submit/i.test(String(row[2]))));
  assert.equal(page.calls.some((row) => row[0] === 'close'), false);
  assert.ok(result.remaining.some((row) => row.label === 'Gender'));
  assert.ok(result.remaining.some((row) => row.label === 'Country'));
});

test('replay continues after an unmatched combobox instead of aborting the fill', async () => {
  const page = fakePage();
  page.getByRole = (role, opts = {}) => {
    const name = String(opts.name || '');
    const missing = /NotARealOption/i.test(name);
    return {
      click: async () => { page.calls.push(['click', role, name]); },
      check: async () => { page.calls.push(['check', name]); },
      count: async () => {
        if (role === 'combobox') return /Gender|Country/i.test(name) ? 1 : 0;
        if (missing) return 0;
        return 1;
      },
      nth: () => ({
        click: async () => { page.calls.push(['click', role, name]); },
        fill: async () => {},
      }),
      first: () => ({
        click: async () => { page.calls.push(['click', role, name]); },
        check: async () => { page.calls.push(['check', name]); },
        isVisible: async () => true,
      }),
    };
  };
  const progress = [];
  const result = await replayBoundForm({
    playbook: [
      'Open the URL - https://job-boards.greenhouse.io/chime/jobs/1',
      'First Name* - fill - Santosh',
      'Gender - select - NotARealOption',
      'Email* - fill - santo@example.com',
    ].join('\n'),
    headed: true,
    submit: false,
    pageFactory: async () => ({ page, close: async () => { page.calls.push(['close']); } }),
    onProgress: (event) => progress.push(event.last_command),
  });
  assert.ok(page.calls.some((row) => row[0] === 'fill' && String(row[1]).includes('First Name') && row[2] === 'Santosh'));
  assert.ok(page.calls.some((row) => row[0] === 'fill' && String(row[1]).includes('Email')));
  assert.ok(progress.some((line) => /Could not match Gender — left for you/i.test(line)));
  assert.ok((result.unmatched || []).some((label) => /Gender/i.test(label)));
  assert.equal(page.calls.some((row) => row[0] === 'close'), false);
});

test('replay dry-run fills known answers and keeps the page open without submitting', async () => {
  const page = fakePage();
  const result = await replayBoundForm({
    playbook: PLAYBOOK,
    submit: false,
    pageFactory: async () => ({ page, close: async () => { page.calls.push(['close']); } }),
  });
  assert.equal(result.confirmed, false);
  assert.equal(result.dryRun, true);
  assert.ok(page.calls.some((row) => row[0] === 'fill' && String(row[1]).includes('First Name')));
  assert.equal(page.calls.some((row) => row[0] === 'click' && row[1] === 'button' && /submit/i.test(String(row[2]))), false);
  assert.equal(page.calls.some((row) => row[0] === 'close'), false);
});

test('replay reuses the half-filled headed page instead of opening a new URL', async () => {
  const page = fakePage();
  const result = await replayBoundForm({
    playbook: PLAYBOOK,
    reusePage: true,
    pageFactory: async () => ({ page, close: async () => { page.calls.push(['close']); } }),
  });
  assert.equal(result.confirmed, true);
  assert.equal(page.calls.some((row) => row[0] === 'goto'), false);
});

test('replayBoundForm asks the LLM only when a select option is missing', async () => {
  const page = fakePage();
  page.getByRole = (role, opts = {}) => {
    const name = String(opts.name || '');
    const missing = role === 'option' && /United States/i.test(name);
    return {
      click: async () => { page.calls.push(['click', role, name]); },
      check: async () => { page.calls.push(['check', name]); },
      count: async () => {
        if (role === 'combobox') return /Country/i.test(name) ? 1 : 0;
        if (missing) return 0;
        return 1;
      },
      first: () => ({
        click: async () => { page.calls.push(['click', role, name]); },
        check: async () => { page.calls.push(['check', name]); },
      }),
    };
  };
  const chats = [];
  const result = await replayBoundForm({
    playbook: PLAYBOOK,
    pageFactory: async () => ({ page, close: async () => {} }),
    chat: async ({ messages }) => {
      chats.push(messages);
      return { message: { content: 'USA' } };
    },
  });
  assert.equal(result.confirmed, true);
  assert.equal(chats.length, 1);
  assert.match(chats[0][0].content, /Country/);
  assert.ok(page.calls.some((row) => row[0] === 'click' && row[1] === 'option' && /USA/.test(String(row[2]))));
});

test('replay waits after fields and after opening a combobox so options can render', async () => {
  const page = fakePage();
  const waits = [];
  page.waitForTimeout = async (ms) => { waits.push(ms); };
  page.keyboard = { press: async () => {}, type: async () => {} };
  await replayBoundForm({
    playbook: PLAYBOOK,
    pageFactory: async () => ({ page, close: async () => {} }),
  });
  assert.ok(waits.some((ms) => ms >= 300), `expected a field pause, got ${waits.join(',')}`);
  assert.ok(waits.some((ms) => ms >= 400), `expected a combobox open wait, got ${waits.join(',')}`);
});

test('comboStartIndex skips the phone Country flyout', () => {
  assert.equal(comboStartIndex({ label: 'Country', value: 'United States', count: 2 }), 1);
  assert.equal(comboStartIndex({ label: 'Country', value: '+1', count: 2 }), 0);
  assert.equal(comboStartIndex({ label: 'Email', value: 'a@b.com', count: 2 }), 0);
});

test('searchTerms tries Male then Man for gender dropdowns', () => {
  assert.deepEqual(searchTerms('Male'), ['Male', 'Man']);
  assert.ok(searchTerms("No, I don't have a disability").includes('No'));
});

test('searchTerms types the city first for location typeaheads', () => {
  assert.deepEqual(
    searchTerms('Austin, Texas, United States', 'Location (City)'),
    ['Austin', 'Austin, Texas, United States'],
  );
});

test('bestOptionText maps Male to Man and long No answers to No', () => {
  assert.equal(bestOptionText(['Man', 'Woman', 'Decline to self-identify'], 'Male'), 'Man');
  assert.equal(
    bestOptionText(['Yes', 'No', 'Decline to self-identify'], "No, I don't have a disability"),
    'No',
  );
  assert.equal(
    bestOptionText(['Cisgender', 'Transgender', 'Decline to self-identify'], 'Straight'),
    'Decline to self-identify',
  );
});

test('replayBoundForm skips Enter manually and still fills First Name when labels duplicate', async () => {
  const page = fakePage();
  const result = await replayBoundForm({
    playbook: [
      PLAYBOOK,
      'Enter manually - fill - .pdf',
    ].join('\n'),
    pageFactory: async () => ({ page, close: async () => {} }),
  });
  assert.equal(result.confirmed, true);
  assert.equal(result.filled.includes('Enter manually'), false);
  assert.ok(page.calls.some((row) => row[0] === 'fill' && String(row[1]).includes('First Name')));
});

test('attach uses the hidden #resume input and never clicks Attach', async () => {
  const page = fakePage();
  await replayBoundForm({
    playbook: PLAYBOOK,
    pageFactory: async () => ({ page, close: async () => {} }),
  });
  assert.ok(page.calls.some((row) => row[0] === 'upload' && String(row[1]).includes('#resume')));
  assert.equal(page.calls.some((row) => row[0] === 'click' && /attach/i.test(String(row[2] || row[1]))), false);
});

test('attach throws when the resume file is missing', async () => {
  const page = fakePage();
  await assert.rejects(
    () => replayBoundForm({
      playbook: 'Resume/CV - attach - /tmp/missing-form-replay-resume.docx',
      pageFactory: async () => ({ page, close: async () => {} }),
    }),
    /Resume file not found/,
  );
});

test('attach throws when the resume path is a folder', async () => {
  const dir = fs.mkdtempSync('/tmp/org-exp-');
  const page = fakePage();
  await assert.rejects(
    () => replayBoundForm({
      playbook: `Resume/CV - attach - ${dir}`,
      pageFactory: async () => ({ page, close: async () => {} }),
    }),
    /Resume file not found|not a file/i,
  );
});

test('failed attach leaves the headed page open', async () => {
  let closed = false;
  const page = fakePage();
  await assert.rejects(
    () => replayBoundForm({
      playbook: 'Resume/CV - attach - /tmp/missing-keep-open.docx',
      pageFactory: async () => ({
        page,
        close: async () => {
          closed = true;
        },
      }),
    }),
    /Resume file not found/,
  );
  assert.equal(closed, false);
});
