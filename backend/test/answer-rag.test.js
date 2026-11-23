import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { extractResumeText } from '../src/services/resumeText.js';
import { chunkText, composePlaybookAnswers, formatAnswerValue, proposePlaybookAnswers, retrieveChunks } from '../src/services/answerRag.js';

function writeDocx(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-docx-'));
  fs.mkdirSync(path.join(dir, 'word'));
  fs.writeFileSync(
    path.join(dir, 'word', 'document.xml'),
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
  );
  const file = path.join(dir, 'resume.docx');
  execFileSync('zip', ['-q', '-r', file, 'word'], { cwd: dir });
  return file;
}

test('formatAnswerValue drops objects and leaked field keys', () => {
  assert.equal(formatAnswerValue([{ title: 'Engineer', company: 'Clumio' }, { foo: 1 }]), 'Engineer at Clumio');
  assert.equal(formatAnswerValue('open_to_relocation', 'open_to_relocation'), '');
  assert.equal(formatAnswerValue('[object Object],[object Object]'), '');
  assert.equal(formatAnswerValue('Austin, Texas, United States'), 'Austin, Texas, United States');
});

test('extractResumeText reads paragraphs from a docx', () => {
  const file = writeDocx('Santosh Reddy · Austin, Texas, United States · Software Engineer');
  assert.match(extractResumeText(file), /Austin, Texas, United States/);
  assert.match(extractResumeText(file), /Software Engineer/);
});

test('retrieveChunks returns resume snippets that overlap the question', () => {
  const chunks = chunkText([
    'Built distributed systems in Go.',
    'Austin, Texas, United States',
    'Open to relocate for the right role.',
  ].join('\n'));
  const hits = retrieveChunks('Location (City)', chunks, 2);
  assert.ok(hits.some((row) => /Austin/.test(row)));
  assert.equal(hits.some((row) => /distributed systems/.test(row)), false);
});

test('proposePlaybookAnswers fills easy required questions from profile without calling the LLM', async () => {
  const chats = [];
  const proposed = await proposePlaybookAnswers({
    questions: [
      { label: 'Country', field: 'country', options: ['United States', 'Canada'] },
      { label: 'Are you Hispanic/Latino?', options: ['Yes', 'No', 'Decline to self-identify'] },
      { label: 'Are you eligible to work in the country for which this role is located?', options: ['Yes', 'No'] },
      { label: 'Will you require Commvault to sponsor a work visa?', field: 'needs_sponsorship', options: ['Yes', 'No'] },
      { label: 'Are you at least 18 years or older?', options: ['Yes', 'No'] },
      { label: 'Gender', field: 'gender', options: ['Male', 'Female', 'Decline to self-identify'] },
      { label: 'Veteran Status', field: 'veteran_status', options: ['I am not a protected veteran', 'Decline to self-identify'] },
    ],
    profile: {
      location: 'Charlotte, NC, United States',
      gender: 'Male',
      needs_sponsorship: true,
      work_auth: 'OPT / STEM OPT',
      work_eligible: 'Yes',
      over_18: 'Yes',
    },
    resumeText: '',
    chat: async () => {
      chats.push(true);
      return { message: { content: '{}' } };
    },
  });
  assert.equal(proposed.Country, 'United States');
  assert.equal(proposed['Are you Hispanic/Latino?'], 'Decline to self-identify');
  assert.equal(proposed['Are you eligible to work in the country for which this role is located?'], 'Yes');
  assert.equal(proposed['Will you require Commvault to sponsor a work visa?'], 'Yes');
  assert.equal(proposed['Are you at least 18 years or older?'], 'Yes');
  assert.equal(proposed.Gender, 'Male');
  assert.equal(proposed['Veteran Status'], 'I am not a protected veteran');
  assert.equal(chats.length, 0);
});

test('composePlaybookAnswers prefers profile, then memory, then resume guesses', () => {
  const proposed = composePlaybookAnswers({
    questions: [
      { label: 'First Name', field: 'first_name' },
      { label: 'How did you hear about this job?' },
      { label: 'Location (City)', field: 'location' },
    ],
    profile: { name: 'Santosh Reddy', location: '' },
    resumeText: 'Santosh Reddy · Austin, Texas, United States · Software Engineer',
    memory: { how_did_you_hear_about_this_job: 'LinkedIn' },
  });
  assert.equal(proposed['First Name'], 'Santosh');
  assert.equal(proposed['How did you hear about this job?'], 'LinkedIn');
  assert.equal(proposed['Location (City)'], 'Austin, Texas, United States');
});

test('proposePlaybookAnswers keeps high-confidence LLM answers and drops low-confidence ones', async () => {
  const proposed = await proposePlaybookAnswers({
    questions: [
      { label: 'Have you previously worked for this organization?' },
      { label: 'LinkedIn Profile', field: 'linkedin_url' },
    ],
    profile: { name: 'Santosh' },
    resumeText: 'linkedin.com/in/santoshreddypas Software Engineer',
    chat: async () => ({
      message: {
        content: JSON.stringify({
          'Have you previously worked for this organization?': { value: 'No', confidence: 0.4 },
          'LinkedIn Profile': { value: 'https://www.linkedin.com/in/santoshreddypas', confidence: 0.92 },
        }),
      },
    }),
  });
  assert.equal(proposed['Have you previously worked for this organization?'], undefined);
  assert.equal(proposed['LinkedIn Profile'], 'https://www.linkedin.com/in/santoshreddypas');
});

test('proposePlaybookAnswers fills location from resume without calling the LLM', async () => {
  const chats = [];
  const proposed = await proposePlaybookAnswers({
    questions: [
      { label: 'Location (City)', field: 'location' },
    ],
    profile: { email: 'santo@example.com' },
    resumeText: 'Santosh Reddy\nAustin, Texas, United States\nSoftware Engineer at Clumio',
    chat: async () => {
      chats.push(true);
      return { message: { content: '{}' } };
    },
  });
  assert.equal(proposed['Location (City)'], 'Austin, Texas, United States');
  assert.equal(chats.length, 0);
});

test('proposePlaybookAnswers uses retrieved resume snippets in the LLM prompt', async () => {
  const prompts = [];
  const proposed = await proposePlaybookAnswers({
    questions: [{ label: 'Current Job Title', field: 'current_title' }],
    profile: { name: 'Santosh' },
    resumeText: 'PROFESSIONAL EXPERIENCE\nTechnical Content Engineer, Cloud Native at Clumio\nAustin, Texas',
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return { message: { content: JSON.stringify({ 'Current Job Title': 'Technical Content Engineer' }) } };
    },
  });
  assert.match(prompts[0], /Technical Content Engineer/);
  assert.equal(proposed['Current Job Title'], 'Technical Content Engineer');
});
