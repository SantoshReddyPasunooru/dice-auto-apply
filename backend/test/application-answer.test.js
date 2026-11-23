import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-answers-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { saveProfile } = await import('../src/services/profileService.js');
const {
  answersFor,
  questionKey,
  upsertAnswer,
  upsertAnswers,
} = await import('../src/models/applicationAnswerModel.js');

initDatabase();
const profile = saveProfile('answers@example.com', { name: 'Answer User', phone: '555-0100' });

test('questionKey slugs a Greenhouse label', () => {
  assert.equal(questionKey('How did you hear about this job?*'), 'how_did_you_hear_about_this_job');
  assert.equal(questionKey('First Name'), 'first_name');
});

test('application_answers upserts by profile and question key', () => {
  upsertAnswer({
    profileId: profile.id,
    label: 'How did you hear about this job?',
    value: 'LinkedIn',
    source: 'human',
  });
  upsertAnswer({
    profileId: profile.id,
    label: 'How did you hear about this job?*',
    value: 'Indeed',
    source: 'human',
  });
  const saved = answersFor(profile.id);
  assert.equal(saved['How did you hear about this job?'], 'Indeed');
  assert.equal(saved.how_did_you_hear_about_this_job, 'Indeed');
});

test('application_answers keep values per profile', () => {
  const other = saveProfile('answers-other@example.com', { name: 'Other Answer' });
  upsertAnswers(other.id, [
    { label: 'How did you hear about this job?', value: 'Referral', source: 'llm' },
    { label: 'What are your base salary expectations?', value: '160000', source: 'human' },
  ]);
  const mine = answersFor(profile.id);
  const theirs = answersFor(other.id);
  assert.equal(mine.how_did_you_hear_about_this_job, 'Indeed');
  assert.equal(theirs.how_did_you_hear_about_this_job, 'Referral');
  assert.equal(theirs['What are your base salary expectations?'], '160000');
  assert.equal(mine['What are your base salary expectations?'] || '', '');
});
