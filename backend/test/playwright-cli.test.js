import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  chooseResumeScript,
  closeHeadedSession,
  fulfillRecordChooser,
  parseTabList,
  pendingFileChooser,
  pickRecordFile,
  recordUploadSource,
  snapshotFormPage,
} from '../src/services/playwrightCli.js';

test('record upload source binds filechooser to the teacher resume', () => {
  const source = recordUploadSource('/tmp/owner.docx');
  assert.match(source, /filechooser/);
  assert.match(source, /setFiles\(resume\)/);
  assert.match(source, /input#resume/);
  assert.match(source, /\/tmp\/owner\.docx/);
});

test('pending file chooser from Playwright headed record is fulfilled with the teacher resume', () => {
  const resume = path.join(os.tmpdir(), 'owner-record.docx');
  fs.writeFileSync(resume, 'resume');
  const output = '### Modal state\n- [File chooser]: can be handled by upload';
  assert.equal(pendingFileChooser(output), true);
  const calls = [];
  const result = fulfillRecordChooser({
    session: 'commvault:url:1:1',
    resume,
    output,
    run: (args) => {
      calls.push(args);
      return { stdout: 'uploaded' };
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], ['-s=commvault:url:1:1', 'upload', resume]);
});

test('choose resume script opens a macOS Finder file dialog', () => {
  const script = chooseResumeScript();
  assert.match(script, /choose file/i);
  assert.match(script, /Choose resume/i);
});

test('pick record file uploads the Finder-chosen resume when a chooser is pending', () => {
  const resume = path.join(os.tmpdir(), 'finder-resume.docx');
  fs.writeFileSync(resume, 'resume');
  const calls = [];
  const result = pickRecordFile({
    session: 'commvault:url:1:1',
    pending: true,
    chooseFile: () => resume,
    run: (args) => {
      calls.push(args);
      return { stdout: 'uploaded' };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.resume, resume);
  assert.equal(result.filename, 'finder-resume.docx');
  assert.deepEqual(calls[0], ['-s=commvault:url:1:1', 'upload', resume]);
});

test('close headed session stops the browser and deletes the Chrome profile', () => {
  const calls = [];
  const result = closeHeadedSession({
    session: 'chime:url:1:1',
    run: (args) => {
      calls.push(args);
      return { status: 0, stdout: 'ok' };
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], ['-s=chime:url:1:1', 'close']);
  assert.deepEqual(calls[1], ['-s=chime:url:1:1', 'delete-data']);
});

test('close headed session skips when no session name is given', () => {
  const calls = [];
  const result = closeHeadedSession({
    session: '',
    run: (args) => {
      calls.push(args);
      return { status: 0 };
    },
  });
  assert.equal(result.ok, false);
  assert.equal(calls.length, 0);
});

test('parseTabList reads indexed Playwright CLI tabs', () => {
  const tabs = parseTabList([
    '[0] about:blank New Tab',
    '[1] https://www.quinstreet.com/careers?gh_jid=8113388 Careers - QuinStreet',
  ].join('\n'));
  assert.equal(tabs[0].index, 0);
  assert.equal(tabs[0].blank, true);
  assert.equal(tabs[1].index, 1);
  assert.match(tabs[1].url, /quinstreet/);
  assert.equal(tabs[1].blank, false);
});

test('snapshotFormPage switches off about:blank onto the form tab and closes leftover blank tabs', () => {
  let selected = 0;
  const calls = [];
  const blank = [
    '### Page',
    '- Page URL: about:blank',
    '- Page Title: New Tab',
    '### Snapshot',
    '- generic [ref=e1]: New Tab',
  ].join('\n');
  const form = [
    '### Page',
    '- Page URL: https://www.quinstreet.com/careers?gh_jid=8113388',
    '- Page Title: Careers - QuinStreet',
    '### Snapshot',
    '- generic [ref=e0]: First Name*',
    '- textbox "First Name" [ref=e1]',
  ].join('\n');
  const page = snapshotFormPage({
    session: 'quinstreet:url:1:1',
    run: (args) => {
      calls.push(args);
      const cmd = args.filter((item) => !String(item).startsWith('-s='));
      if (cmd[0] === 'snapshot') {
        return { stdout: selected === 0 ? blank : form, status: 0 };
      }
      if (cmd[0] === 'tab-list') {
        return {
          stdout: [
            '[0] about:blank New Tab',
            '[1] https://www.quinstreet.com/careers?gh_jid=8113388 Careers - QuinStreet',
          ].join('\n'),
          status: 0,
        };
      }
      if (cmd[0] === 'tab-select') {
        selected = Number(cmd[1]);
        return { stdout: 'ok', status: 0 };
      }
      return { stdout: 'ok', status: 0 };
    },
  });
  assert.match(page.snapshot, /First Name/);
  assert.equal(page.switched, true);
  assert.ok(calls.some((row) => row.includes('tab-select') && row.includes('1')));
  assert.ok(calls.some((row) => row.includes('tab-close') && row.includes('0')));
});

test('snapshotFormPage keeps a truly empty page without inventing fields', () => {
  const page = snapshotFormPage({
    session: 'quinstreet:url:1:2',
    run: (args) => {
      const cmd = args.filter((item) => !String(item).startsWith('-s='));
      if (cmd[0] === 'tab-list') {
        return { stdout: '[0] about:blank New Tab', status: 0 };
      }
      return {
        stdout: [
          '### Page',
          '- Page URL: about:blank',
          '- Page Title: New Tab',
          '### Snapshot',
          '- heading "Job" [level=1]',
        ].join('\n'),
        status: 0,
      };
    },
  });
  assert.equal(/textbox "/.test(page.snapshot), false);
});

test('pick record file attaches through the hidden input when no chooser is pending', () => {
  const resume = path.join(os.tmpdir(), 'finder-hidden.docx');
  fs.writeFileSync(resume, 'resume');
  const armed = [];
  const result = pickRecordFile({
    session: 'commvault:url:1:1',
    pending: false,
    chooseFile: () => resume,
    arm: (opts) => {
      armed.push(opts);
      return { ok: true };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(armed[0].session, 'commvault:url:1:1');
  assert.equal(armed[0].resume, resume);
});
