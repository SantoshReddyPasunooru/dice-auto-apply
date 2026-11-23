import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-passport-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
fs.writeFileSync('/tmp/passport.docx', 'resume');

const { initDatabase } = await import('../src/db/database.js');
const { saveProfile } = await import('../src/services/profileService.js');
const {
  PASSPORT_REQUIRED,
  passportCompleteness,
  syncPassportAnswers,
} = await import('../src/services/applyPassport.js');
const { fieldForLabel, profileFields } = await import('../src/services/playbookTemplate.js');
const { composePlaybookAnswers, proposePlaybookAnswers } = await import('../src/services/answerRag.js');
const { answersFor, upsertAnswer } = await import('../src/models/applicationAnswerModel.js');

initDatabase();

function completePassport(overrides = {}) {
  return {
    name: 'Santosh Reddy',
    phone: '704-726-8793',
    email: 'passport@example.com',
    linkedin_url: 'https://www.linkedin.com/in/santoshreddyp/',
    default_resume: '/tmp/passport.docx',
    country: 'United States',
    location: 'Charlotte, NC, United States',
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
    preferred_name: 'Santosh',
    ...overrides,
  };
}

test('passport completeness is 20/20 only when every required key is filled', () => {
  assert.equal(PASSPORT_REQUIRED.length, 20);
  const incomplete = passportCompleteness({
    ...completePassport(),
    expected_salary: '',
  });
  assert.equal(incomplete.ready, false);
  assert.equal(incomplete.filled, 19);
  assert.equal(incomplete.required, 20);
  assert.ok(incomplete.missing.includes('expected_salary'));
  assert.match(incomplete.label, /19\/20/);
  const ready = passportCompleteness(completePassport());
  assert.equal(ready.ready, true);
  assert.equal(ready.filled, 20);
});

test('saving a profile syncs passport fields into application_answers', () => {
  const profile = saveProfile('passport-sync@example.com', completePassport({
    email: 'passport-sync@example.com',
  }));
  syncPassportAnswers(profile);
  const saved = answersFor(profile.id);
  assert.equal(saved.how_did_you_hear, 'LinkedIn');
  assert.equal(saved.expected_salary, '160000');
  assert.equal(saved.work_eligible, 'Yes');
  assert.equal(saved['How did you hear about this job?'], 'LinkedIn');
});

test('field aliases map Greenhouse wording onto passport keys', () => {
  assert.equal(fieldForLabel('Are you legally authorized to work in the United States?'), 'work_eligible');
  assert.equal(fieldForLabel('Are you eligible to work in the country for which this role is located?'), 'work_eligible');
  assert.equal(fieldForLabel('How did you hear about this job?'), 'how_did_you_hear');
  assert.equal(fieldForLabel('What are your base salary expectations?'), 'expected_salary');
  assert.equal(fieldForLabel('Are you at least 18 years or older?'), 'over_18');
  assert.equal(
    fieldForLabel('Are you currently subject to any agreement with a former employer/third party (such as a non-solicitation or non-compete agreement)'),
    'non_compete',
  );
  const fields = profileFields(completePassport());
  assert.equal(fields.work_eligible, 'Yes');
  assert.equal(fields.how_did_you_hear, 'LinkedIn');
  assert.equal(fields.expected_salary, '160000');
});

test('composePlaybookAnswers fills authorized, source, and salary from passport without LLM', () => {
  const proposed = composePlaybookAnswers({
    questions: [
      { label: 'Are you legally authorized to work in the United States?', options: ['Yes', 'No'] },
      { label: 'How did you hear about this job?' },
      { label: 'What are your base salary expectations?' },
      { label: 'First Name', field: 'first_name' },
    ],
    profile: completePassport(),
    resumeText: 'Santosh Reddy · Charlotte, NC, United States',
    memory: {},
  });
  assert.equal(proposed['Are you legally authorized to work in the United States?'], 'Yes');
  assert.equal(proposed['How did you hear about this job?'], 'LinkedIn');
  assert.equal(proposed['What are your base salary expectations?'], '160000');
  assert.equal(proposed['First Name'], 'Santosh');
});

test('novel essays stay empty for the human 5 percent', async () => {
  const chats = [];
  const proposed = await proposePlaybookAnswers({
    questions: [
      { label: 'Why do you want to work at Chime?', required: true },
      { label: 'Cover Letter' },
    ],
    profile: completePassport(),
    resumeText: 'Santosh Reddy Software Engineer at Clumio',
    chat: async ({ messages }) => {
      chats.push(messages[0].content);
      return { message: { content: JSON.stringify({ 'Why do you want to work at Chime?': 'Because' }) } };
    },
  });
  assert.equal(proposed['Why do you want to work at Chime?'] || '', '');
  assert.equal(proposed['Cover Letter'] || '', '');
  assert.equal(chats.length, 0);
});

test('saving a human essay reuses it on the next matching question_key', () => {
  const profile = saveProfile('essay-reuse@example.com', completePassport({
    email: 'essay-reuse@example.com',
  }));
  upsertAnswer({
    profileId: profile.id,
    label: 'Why do you want to work at Chime?',
    value: 'I like the mission',
    source: 'human',
  });
  const proposed = composePlaybookAnswers({
    questions: [{ label: 'Why do you want to work at Chime?', required: true }],
    profile: completePassport({ email: 'essay-reuse@example.com' }),
    resumeText: '',
    memory: answersFor(profile.id),
  });
  assert.equal(proposed['Why do you want to work at Chime?'], 'I like the mission');
});
