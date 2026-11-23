import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-job-answer-fill-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
const resumePath = path.join(tmpRoot, 'resume.docx');
fs.writeFileSync(resumePath, 'resume');

const { initDatabase } = await import('../src/db/database.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { getJobGaps, readJobFields } = await import('../src/services/jobPickService.js');
const { createProfile, saveProfile } = await import('../src/services/profileService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');
const { chatDeepSeek } = await import('../src/services/ollamaChat.js');
const {
  fillJobAnswers,
  proposeJobAnswers,
} = await import('../src/services/jobAnswerFill.js');

initDatabase();

function completePassport(overrides = {}) {
  return {
    phone: '704-726-8793',
    linkedin_url: 'https://www.linkedin.com/in/example/',
    default_resume: resumePath,
    country: 'United States',
    location: 'Austin, TX',
    work_eligible: 'Yes',
    needs_sponsorship: true,
    work_auth: 'OPT / STEM OPT',
    current_title: 'Software Engineer',
    years_experience: 4,
    expected_salary: '160000',
    how_did_you_hear: 'LinkedIn',
    available_to_start: 'Immediately',
    open_to_relocation: true,
    over_18: 'Yes',
    non_compete: 'No',
    preferred_name: 'Ready',
    gender: 'Male',
    ...overrides,
  };
}

const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };

test('sexual orientation without options declines instead of inventing a demographic', async () => {
  let chats = 0;
  const result = await proposeJobAnswers({
    questions: [
      { label: 'I identify as', role: 'textbox' },
      { label: 'I identify my sexual orientation as', role: 'textbox' },
    ],
    profile: completePassport({ gender: 'Male' }),
    chat: async () => {
      chats += 1;
      throw new Error('should not chat');
    },
  });
  assert.equal(chats, 0);
  assert.equal(result.answers['I identify as'], 'Male');
  assert.equal(result.answers['I identify my sexual orientation as'], 'Decline to self-identify');
  assert.equal(result.warning, '');
});

test('certify true-and-accurate proposes Yes without a chat call', async () => {
  let chats = 0;
  const label = 'I certify that all information provided in this application is true and accurate.';
  const result = await proposeJobAnswers({
    questions: [{ label, role: 'textbox' }],
    profile: completePassport(),
    chat: async () => {
      chats += 1;
      throw new Error('should not chat');
    },
  });
  assert.equal(chats, 0);
  assert.equal(result.answers[label], 'Yes');
});

test('similar saved answers reuse on a different label without a chat call', async () => {
  const describe = 'Please describe your experience with Ads Ranking (Ranking or Targeting).';
  const confirm = 'Experience with Ads Ranking is required for this role. Please confirm that you have industry experience with Ads Ranking.';
  let chats = 0;
  const result = await proposeJobAnswers({
    questions: [{ label: confirm, role: 'textbox' }],
    profile: completePassport(),
    savedAnswers: {
      [describe]: 'Built ads ranking and targeting models at Nextdoor using Python and AWS.',
    },
    chat: async () => {
      chats += 1;
      throw new Error('should not chat');
    },
  });
  assert.equal(chats, 0);
  assert.match(result.answers[confirm], /ads ranking/i);
});

test('similar saved paragraph becomes Yes on a yes/no confirmation', async () => {
  const describe = 'Please describe your experience with Ads Ranking.';
  const confirm = 'Please confirm that you have industry experience with Ads Ranking.';
  const result = await proposeJobAnswers({
    questions: [{ label: confirm, role: 'combobox', options: ['Yes', 'No'] }],
    profile: completePassport(),
    savedAnswers: { [describe]: 'Built ads ranking models at Nextdoor.' },
  });
  assert.equal(result.answers[confirm], 'Yes');
});

test('markdown-fenced JSON from chat still fills describe-experience leftover', async () => {
  const label = 'Please describe your experience with Ads Ranking (Ranking or Targeting).';
  const result = await proposeJobAnswers({
    questions: [{ label, role: 'textbox' }],
    profile: completePassport(),
    resumeText: 'Built ads ranking and targeting pipelines at Nextdoor.',
    chat: async () => ({
      message: {
        content: `\`\`\`json\n${JSON.stringify({ [label]: 'Built ads ranking and targeting pipelines at Nextdoor.' })}\n\`\`\``,
      },
    }),
  });
  assert.match(result.answers[label], /ads ranking/i);
  assert.equal(result.warning, '');
});

test('chat JSON keys still match when trailing punctuation differs', async () => {
  const label = 'Experience with Ads Ranking is required for this role. Please confirm that you have industry experience with Ads Ranking.';
  const result = await proposeJobAnswers({
    questions: [{ label, role: 'textbox' }],
    profile: completePassport(),
    resumeText: 'Built ads ranking models.',
    chat: async () => ({
      message: {
        content: JSON.stringify({
          [label.replace(/\.$/, '')]: 'Yes. I have industry experience with ads ranking.',
        }),
      },
    }),
  });
  assert.match(result.answers[label], /yes/i);
});

test('empty first chat reply retries and fills leftover experience questions', async () => {
  const label = 'Please describe your experience with Ads Ranking (Ranking or Targeting).';
  let calls = 0;
  const result = await proposeJobAnswers({
    questions: [{ label, role: 'textbox' }],
    profile: completePassport(),
    resumeText: 'Built ads ranking and targeting pipelines at Nextdoor.',
    chat: async () => {
      calls += 1;
      if (calls === 1) return { message: { content: '' } };
      return {
        message: {
          content: JSON.stringify({ [label]: 'Built ads ranking and targeting pipelines at Nextdoor.' }),
        },
      };
    },
  });
  assert.equal(calls, 2);
  assert.match(result.answers[label], /ads ranking/i);
  assert.equal(result.warning, '');
});

test('describe your experience is sent to chat with resume text and is not treated as an essay', async () => {
  const label = 'Please describe your experience with Ads Ranking (Ranking or Targeting).';
  const confirm = 'Experience with Ads Ranking is required for this role. Please confirm that you have industry experience with Ads Ranking.';
  const resumeText = 'Santosh Reddy. Software Engineer. Built ads ranking and targeting pipelines at Nextdoor.';
  const prompts = [];
  const result = await proposeJobAnswers({
    questions: [
      { label, role: 'textbox' },
      { label: confirm, role: 'textbox' },
    ],
    profile: completePassport(),
    resumeText,
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return {
        message: {
          content: JSON.stringify({
            [label]: 'Built ads ranking and targeting pipelines at Nextdoor.',
            [confirm]: 'Yes. I have industry experience with ads ranking and targeting at Nextdoor.',
          }),
        },
      };
    },
  });
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /ads ranking and targeting pipelines/i);
  assert.match(prompts[0], /admin would/i);
  assert.match(result.answers[label], /ads ranking/i);
  assert.match(result.answers[confirm], /yes/i);
});

// Confirmed live (Nimble Way/Comeet, Clera/Ashby, Dayforce): the gap-filling call only ever
// saw a text description of each field -- exactly where a brand-new ATS's odd layout or a
// custom widget that doesn't map cleanly to a role/option list trips it up. When a
// screenshot is available, it's attached to the SAME call as an image alongside the
// existing text, rather than replacing it or requiring a second call.
test('a screenshot, when provided, is attached as an image alongside the existing text prompt', async () => {
  const label = 'Preferred start date';
  const image = Buffer.from('fake-png-bytes').toString('base64');
  let sentContent;
  await proposeJobAnswers({
    questions: [{ label, role: 'textbox' }],
    profile: completePassport(),
    image,
    chat: async ({ messages }) => {
      sentContent = messages[0].content;
      return { message: { content: JSON.stringify({ [label]: 'Immediately' }) } };
    },
  });
  assert.ok(Array.isArray(sentContent), 'message content should become a multi-part array when an image is attached');
  assert.equal(sentContent[0].type, 'text');
  assert.match(sentContent[0].text, new RegExp(label));
  assert.equal(sentContent[1].type, 'image_url');
  assert.equal(sentContent[1].image_url.url, `data:image/png;base64,${image}`);
});

test('without a screenshot, the message content stays a plain string (unchanged from before)', async () => {
  const label = 'Preferred start date';
  let sentContent;
  await proposeJobAnswers({
    questions: [{ label, role: 'textbox' }],
    profile: completePassport(),
    chat: async ({ messages }) => {
      sentContent = messages[0].content;
      return { message: { content: JSON.stringify({ [label]: 'Immediately' }) } };
    },
  });
  assert.equal(typeof sentContent, 'string');
});

test('saved similar answers reuse on a later job without persisting until save', async () => {
  const person = saveProfile('ads.fill@example.com', completePassport({
    name: 'Ads Maya',
    email: 'ads.fill@example.com',
    preferred_name: 'Maya',
  }));
  const describe = 'Please describe your experience with Ads Ranking (Ranking or Targeting).';
  saveProfile(person.email, {
    ...completePassport({
      name: 'Ads Maya',
      email: person.email,
      preferred_name: 'Maya',
    }),
    job_answers: [{ label: describe, value: 'Built ads ranking and targeting models at Nextdoor.' }],
  });
  const job = saveJobLink(adminUser, { url: 'https://jobs.example.com/fill-similar' });
  const confirm = 'Experience with Ads Ranking is required for this role. Please confirm that you have industry experience with Ads Ranking.';
  readJobFields(adminUser, { url: job.url }, {
    readForm: () => [
      { label: 'First Name', role: 'textbox', required: true },
      { label: 'Email', role: 'textbox', required: true },
      { label: 'Resume/CV', role: 'upload', required: true },
      { label: confirm, role: 'textbox', required: true },
    ],
  });
  let chats = 0;
  const filled = await fillJobAnswers(adminUser, { url: job.url, email: person.email }, {
    chat: async () => {
      chats += 1;
      throw new Error('should reuse saved answer');
    },
  });
  assert.equal(chats, 0);
  assert.match(filled.answers[confirm], /ads ranking/i);
  assert.equal(getJobGaps(adminUser, { url: job.url, email: person.email }).eligible, false);
  saveProfile(person.email, {
    ...completePassport({
      name: 'Ads Maya',
      email: person.email,
      preferred_name: 'Maya',
    }),
    job_answers: [{ label: confirm, value: filled.answers[confirm] }],
  });
  assert.equal(getJobGaps(adminUser, { url: job.url, email: person.email }).eligible, true);
});

test('acknowledgement labels propose Yes without a chat call', async () => {
  let chats = 0;
  const result = await proposeJobAnswers({
    questions: [
      { label: 'By checking this box, I consent to Chime collecting my responses.', role: 'checkbox' },
      { label: 'I agree to the terms', role: 'combobox', options: ['I agree', 'I do not agree'] },
    ],
    profile: completePassport(),
    chat: async () => {
      chats += 1;
      throw new Error('should not chat');
    },
  });
  assert.equal(chats, 0);
  assert.equal(result.answers['By checking this box, I consent to Chime collecting my responses.'], 'Yes');
  assert.equal(result.answers['I agree to the terms'], 'I agree');
  assert.equal(result.warning, '');
});

test('hybrid office-presence proposes Yes and a relocation justification when there are no options', async () => {
  const label = 'Do you acknowledge that this is a hybrid role based in San Francisco or New York and you will be required to come into the office four days a week?';
  const result = await proposeJobAnswers({
    questions: [{ label, role: 'textbox' }],
    profile: completePassport({ open_to_relocation: true, location: 'Austin, TX' }),
  });
  const value = result.answers[label];
  assert.match(value, /^Yes/i);
  assert.match(value, /open to relocation/i);
  assert.match(value, /San Francisco or New York/i);
});

test('hybrid dropdown output is one of the stored options', async () => {
  const label = 'Do you acknowledge this is a hybrid role?';
  const result = await proposeJobAnswers({
    questions: [{ label, role: 'combobox', options: ['Yes', 'No'] }],
    profile: completePassport({ open_to_relocation: true }),
  });
  assert.equal(result.answers[label], 'Yes');
});

test('OpenRouter path is used when a key is set', async () => {
  const label = 'Are you able to travel 25% of the time?';
  const calls = [];
  const chat = (opts) => chatDeepSeek({
    ...opts,
    apiKey: 'sk-or-v1-test',
    fetchImpl: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ [label]: 'Yes' }) } }],
        }),
      };
    },
  });
  const result = await proposeJobAnswers({
    questions: [{ label, role: 'combobox', options: ['Yes', 'No'] }],
    profile: completePassport(),
    chat,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(result.answers[label], 'Yes');
});

test('chat failure still returns rule-based answers', async () => {
  const consent = 'By checking this box, I consent to storing my responses.';
  const leftover = 'Are you able to travel 25% of the time?';
  const result = await proposeJobAnswers({
    questions: [
      { label: consent, role: 'checkbox' },
      { label: leftover, role: 'combobox', options: ['Yes', 'No'] },
    ],
    profile: completePassport(),
    chat: async () => {
      throw new Error('OpenRouter down');
    },
  });
  assert.equal(result.answers[consent], 'Yes');
  assert.equal(result.answers[leftover], undefined);
  assert.match(result.warning, /could not fill these answers/i);
});

test('human-only essay labels are not sent to chat', async () => {
  const prompts = [];
  await proposeJobAnswers({
    questions: [
      { label: 'Why do you want to work here', role: 'textbox' },
      { label: 'By checking this box, I consent.', role: 'checkbox' },
    ],
    profile: completePassport(),
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return { message: { content: '{}' } };
    },
  });
  assert.equal(prompts.length, 0);
});

test('proposals for customer A do not include customer B’s resume or answers', async () => {
  const maya = saveProfile('maya.fill@example.com', completePassport({
    name: 'Maya Chen',
    email: 'maya.fill@example.com',
    preferred_name: 'Maya',
    gender: 'Female',
  }));
  saveProfile('omar.fill@example.com', completePassport({
    name: 'Omar Ali',
    email: 'omar.fill@example.com',
    preferred_name: 'Omar',
    gender: 'Male',
  }));
  const job = saveJobLink(adminUser, { url: 'https://jobs.example.com/fill-isolation' });
  readJobFields(adminUser, { url: job.url }, {
    readForm: () => [
      { label: 'First Name', role: 'textbox', required: true },
      { label: 'Email', role: 'textbox', required: true },
      { label: 'Resume/CV', role: 'upload', required: true },
      { label: 'Are you able to travel 25% of the time?', role: 'combobox', required: true, options: ['Yes', 'No'] },
    ],
  });
  const prompts = [];
  await fillJobAnswers(adminUser, { url: job.url, email: maya.email }, {
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return { message: { content: '{"Are you able to travel 25% of the time?":"Yes"}' } };
    },
  });
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /Maya Chen|maya\.fill@example\.com/i);
  assert.doesNotMatch(prompts[0], /Omar Ali|omar\.fill@example\.com/i);
});

test('fill does not persist until profile save', async () => {
  const person = saveProfile('lea.fill@example.com', completePassport({
    name: 'Lea Kim',
    email: 'lea.fill@example.com',
    preferred_name: 'Lea',
  }));
  const job = saveJobLink(adminUser, { url: 'https://jobs.example.com/fill-persist' });
  const hybrid = 'Do you acknowledge that this is a hybrid role based in San Francisco or New York and you will be required to come into the office four days a week?';
  readJobFields(adminUser, { url: job.url }, {
    readForm: () => [
      { label: 'First Name', role: 'textbox', required: true },
      { label: 'Email', role: 'textbox', required: true },
      { label: 'Resume/CV', role: 'upload', required: true },
      { label: hybrid, role: 'textbox', required: true },
    ],
  });
  const filled = await fillJobAnswers(adminUser, { url: job.url, email: person.email }, {
    chat: async () => ({ message: { content: '{}' } }),
  });
  assert.match(filled.answers[hybrid], /^Yes/i);
  const beforeSave = getJobGaps(adminUser, { url: job.url, email: person.email });
  assert.equal(beforeSave.eligible, false);
  assert.ok(beforeSave.missing.some((row) => row.label === hybrid));

  saveProfile(person.email, {
    ...completePassport({
      name: 'Lea Kim',
      email: person.email,
      preferred_name: 'Lea',
    }),
    job_answers: [{ label: hybrid, value: filled.answers[hybrid] }],
  });
  const afterSave = getJobGaps(adminUser, { url: job.url, email: person.email });
  assert.equal(afterSave.eligible, true);
  assert.equal(afterSave.missing.length, 0);
});

test('dropdown LLM output that is not an option is dropped', async () => {
  const label = 'Are you able to travel 25% of the time?';
  const result = await proposeJobAnswers({
    questions: [{ label, role: 'combobox', options: ['Yes', 'No'] }],
    profile: completePassport(),
    chat: async () => ({
      message: { content: JSON.stringify({ [label]: 'I would be delighted to discuss travel after an offer.' }) },
    }),
  });
  assert.equal(result.answers[label], undefined);
  assert.match(result.warning, /could not fill these answers/i);
});
