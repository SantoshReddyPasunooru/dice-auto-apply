import assert from 'node:assert/strict';
import test from 'node:test';
import { compactCliOutput, replayWithOllama } from '../src/services/ollamaActor.js';

const HUGE_PAGE = [
  'Page URL: https://job-boards.greenhouse.io/chime/jobs/1',
  'Page Title: Job Application for Software Engineer',
  '- heading "About the role" [level=2] [ref=e22]',
  '- paragraph [ref=e25]: We are looking for a Software Engineer to help build our new financial platform',
  '- listitem [ref=e40]: Must have experience in Go',
  '- textbox "First Name" [ref=e116]',
  '- combobox "Country" [ref=e146]',
  '- button "Submit application" [ref=e405]',
].join('\n');

test('compactCliOutput keeps form controls and drops job-description copy', () => {
  const compact = compactCliOutput(HUGE_PAGE);
  assert.match(compact, /Page URL: https:\/\/job-boards.greenhouse.io\/chime\/jobs\/1/);
  assert.match(compact, /textbox "First Name" \[ref=e116\]/);
  assert.match(compact, /combobox "Country" \[ref=e146\]/);
  assert.match(compact, /button "Submit application"/);
  assert.equal(compact.includes('About the role'), false);
  assert.equal(compact.includes('financial platform'), false);
  assert.equal(compact.includes('Must have experience in Go'), false);
});

test('replayWithOllama sends only the latest compact page and reports progress', async () => {
  const chats = [];
  const progress = [];
  await replayWithOllama({
    playbook: 'Open the URL - https://job-boards.greenhouse.io/chime/jobs/1\nFirst Name - Jane',
    skillsText: 'playwright-cli snapshot',
    session: 'fast-1',
    headed: true,
    onProgress: (event) => progress.push(event),
    chat: async ({ messages }) => {
      chats.push(messages);
      if (chats.length === 1) return { message: { content: 'playwright-cli fill e116 Jane' } };
      return { message: { content: '' } };
    },
    runCli: (args) => {
      if (args.includes('open') || args.includes('fill')) return { stdout: HUGE_PAGE };
      return { stdout: '' };
    },
  });
  assert.equal(chats.length, 2);
  for (const messages of chats) {
    const joined = messages.map((row) => row.content).join('\n');
    assert.equal(joined.includes('About the role'), false);
    assert.equal(joined.includes('financial platform'), false);
    assert.match(joined, /textbox "First Name"/);
  }
  assert.equal(
    chats[1].filter((row) => row.role === 'user' && /textbox "First Name"/.test(row.content)).length,
    1,
  );
  assert.equal(progress.length, 1);
  assert.equal(progress[0].turn, 1);
  assert.match(progress[0].last_command, /fill e116 Jane/);
});
