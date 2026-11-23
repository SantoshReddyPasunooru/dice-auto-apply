import assert from 'node:assert/strict';
import test from 'node:test';
import { matchDisclosureOption } from '../src/services/disclosureOptionMatch.js';

const profile = { hispanic: 'no', country: 'United States' };

test('matches ethnicity even when the employer phrases the question as a full sentence', () => {
  // Confirmed live (Globus Medical/Workday): the real label is a full sentence, not the
  // bare word "ethnicity" -- an exact-match guard on the label previously made this
  // matcher never even run for employers who phrase it this way.
  const label = 'Please select the ethnicity that most closely aligns with your self-identification.';
  const options = ['Asian (Not Hispanic or Latino) (United States of America)', 'White (Not Hispanic or Latino) (United States of America)'];
  assert.equal(matchDisclosureOption(label, 'asian', options, profile), 'Asian (Not Hispanic or Latino) (United States of America)');
});

test('still matches a bare "ethnicity" label (unchanged behavior)', () => {
  const options = ['Asian (Not Hispanic or Latino) (United States of America)'];
  assert.equal(matchDisclosureOption('Ethnicity', 'asian', options, profile), options[0]);
});

test('does not resolve ethnicity when the customer identifies as Hispanic or is outside the US', () => {
  const options = ['Asian (Not Hispanic or Latino) (United States of America)'];
  assert.equal(matchDisclosureOption('Ethnicity', 'asian', options, { hispanic: 'yes', country: 'United States' }), null);
  assert.equal(matchDisclosureOption('Ethnicity', 'asian', options, { hispanic: 'no', country: 'Canada' }), null);
});

test('maps an informal "not a veteran" fact to the employer\'s own standard veteran-status wording', () => {
  const label = 'Please select the veteran status that best represents your current status.';
  const options = [
    'I identify as one or more of the classifications of a protected veteran',
    'I am not a protected veteran.',
    "I don't wish to answer",
  ];
  assert.equal(matchDisclosureOption(label, 'not a veteran', options, profile), 'I am not a protected veteran.');
});

test('maps an informal veteran-identifying fact to the "classifications of a protected veteran" option', () => {
  const label = 'Veteran status';
  const options = [
    'I identify as one or more of the classifications of a protected veteran',
    'I am not a protected veteran.',
    "I don't wish to answer",
  ];
  assert.equal(matchDisclosureOption(label, 'I am a protected veteran', options, profile), 'I identify as one or more of the classifications of a protected veteran');
});

test('maps a decline-to-answer veteran fact to the decline option', () => {
  const label = 'Veteran status';
  const options = [
    'I identify as one or more of the classifications of a protected veteran',
    'I am not a protected veteran.',
    "I don't wish to answer",
  ];
  assert.equal(matchDisclosureOption(label, 'prefer not to answer', options, profile), "I don't wish to answer");
});

test('never guesses veteran status when the saved fact itself is ambiguous', () => {
  const label = 'Veteran status';
  const options = ['I identify as one or more of the classifications of a protected veteran', 'I am not a protected veteran.'];
  assert.equal(matchDisclosureOption(label, 'maybe', options, profile), null);
});

test('returns null for unrelated labels', () => {
  assert.equal(matchDisclosureOption('Phone number', 'not a veteran', ['123'], profile), null);
});
