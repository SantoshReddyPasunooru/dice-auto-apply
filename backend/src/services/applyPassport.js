import { upsertAnswers } from '../models/applicationAnswerModel.js';
import { fieldForLabel, profileFields, usableResumePath } from './playbookTemplate.js';

export const PASSPORT_REQUIRED = [
  'first_name',
  'last_name',
  'preferred_name',
  'email',
  'phone',
  'linkedin_url',
  'default_resume',
  'country',
  'location',
  'work_eligible',
  'needs_sponsorship',
  'work_auth',
  'current_title',
  'years_experience',
  'expected_salary',
  'how_did_you_hear',
  'available_to_start',
  'open_to_relocation',
  'over_18',
  'non_compete',
];

export const PASSPORT_OPTIONAL = [
  'gender',
  'hispanic',
  'veteran_status',
  'disability_status',
  'race',
];

export const PASSPORT_PLAIN = {
  first_name: 'first name',
  last_name: 'last name',
  preferred_name: 'preferred name',
  email: 'email',
  phone: 'phone',
  linkedin_url: 'LinkedIn',
  default_resume: 'default resume',
  country: 'country',
  location: 'location',
  work_eligible: 'work eligibility',
  needs_sponsorship: 'sponsorship',
  work_auth: 'work authorization',
  current_title: 'current title',
  years_experience: 'years of experience',
  expected_salary: 'expected salary',
  how_did_you_hear: 'how you heard about jobs',
  available_to_start: 'available to start',
  open_to_relocation: 'open to relocation',
  over_18: 'over 18',
  non_compete: 'non-compete',
};

const PASSPORT_LABELS = {
  first_name: 'First Name',
  last_name: 'Last Name',
  preferred_name: 'Preferred First Name',
  email: 'Email',
  phone: 'Phone',
  linkedin_url: 'LinkedIn Profile',
  default_resume: 'Resume/CV',
  country: 'Country',
  location: 'Location (City)',
  work_eligible: 'Are you legally authorized to work in the United States?',
  needs_sponsorship: 'Will you require sponsorship?',
  work_auth: 'Work authorization',
  current_title: 'Current Job Title',
  years_experience: 'Years of experience',
  expected_salary: 'What are your base salary expectations?',
  how_did_you_hear: 'How did you hear about this job?',
  available_to_start: 'Available to start',
  open_to_relocation: 'Are you open to relocation?',
  over_18: 'Are you at least 18 years or older?',
  non_compete: 'Are you currently subject to a non-compete agreement?',
  gender: 'Gender',
  hispanic: 'Are you Hispanic/Latino?',
  veteran_status: 'Veteran Status',
  disability_status: 'Disability Status',
  race: 'Race',
};

export function isHumanOnlyQuestion(label) {
  const text = String(label || '');
  return /cover\s*letter/i.test(text)
    || /why (do you want to work|this (company|role|job|position)|are you (interested|applying))/i.test(text)
    || /tell us about (yourself|you)/i.test(text)
    || /\bessay\b/i.test(text);
}

export function isPassportKey(field) {
  const key = String(field || '');
  return PASSPORT_REQUIRED.includes(key) || PASSPORT_OPTIONAL.includes(key);
}

const DO_NOT_INVENT = new Set(['expected_salary', 'how_did_you_hear']);

export function llmShouldSkip(label, field) {
  if (isHumanOnlyQuestion(label)) return true;
  const key = field || fieldForLabel(label);
  return DO_NOT_INVENT.has(key);
}

export function passportValues(profile = {}) {
  const fields = profileFields(profile);
  return {
    ...fields,
    years_experience: profile.years_experience,
    expected_salary: profile.expected_salary || fields.expected_salary || '',
    how_did_you_hear: profile.how_did_you_hear || fields.how_did_you_hear || '',
    available_to_start: profile.available_to_start || fields.available_to_start || '',
    work_eligible: fields.work_eligible || yesNo(profile.work_eligible),
    over_18: fields.over_18 || yesNo(profile.over_18),
    non_compete: fields.non_compete || yesNo(profile.non_compete),
    needs_sponsorship: explicitYesNo(profile.needs_sponsorship) || fields.needs_sponsorship,
    open_to_relocation: explicitYesNo(profile.open_to_relocation) || fields.open_to_relocation,
  };
}

export function passportCompleteness(profile = {}) {
  const values = passportValues(profile);
  const missing = PASSPORT_REQUIRED.filter((key) => !isFilled(requiredValue(profile, values, key), key));
  const filled = PASSPORT_REQUIRED.length - missing.length;
  return {
    ready: missing.length === 0,
    filled,
    required: PASSPORT_REQUIRED.length,
    missing,
    missing_words: plainPassportWords(missing),
    score: filled / PASSPORT_REQUIRED.length,
    label: `Core profile ${filled}/${PASSPORT_REQUIRED.length}`,
  };
}

export function plainPassportWords(keys = []) {
  return keys.map((key) => PASSPORT_PLAIN[key] || String(key).replaceAll('_', ' '));
}

export function attachPassport(profile) {
  if (!profile) return profile;
  return { ...profile, passport: passportCompleteness(profile) };
}

export function syncPassportAnswers(profile) {
  if (!profile?.id) return;
  const values = passportValues(profile);
  const rows = [...PASSPORT_REQUIRED, ...PASSPORT_OPTIONAL].flatMap((key) => {
    const value = formatPassportValue(values[key], key);
    if (!value) return [];
    const label = PASSPORT_LABELS[key] || key;
    return [
      { label: key, value, source: 'profile' },
      { label, value, source: 'profile' },
    ];
  });
  upsertAnswers(profile.id, rows, 'profile');
}

function requiredValue(profile, values, key) {
  if (key === 'needs_sponsorship' || key === 'open_to_relocation' || key === 'work_eligible' || key === 'over_18' || key === 'non_compete') {
    return profile[key];
  }
  if (key === 'years_experience' || key === 'expected_salary' || key === 'how_did_you_hear' || key === 'available_to_start' || key === 'current_title' || key === 'work_auth') {
    return profile[key];
  }
  return values[key];
}

function isFilled(value, key) {
  if (key === 'default_resume') return usableResumePath(value);
  if (typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  const text = String(value ?? '').trim();
  return Boolean(text) && !/^select/i.test(text);
}

function formatPassportValue(value, key) {
  if (key === 'default_resume') return usableResumePath(value) ? String(value).trim() : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  return String(value ?? '').trim();
}

function yesNo(value) {
  if (value === true || /^(yes|true)$/i.test(String(value))) return 'Yes';
  if (value === false || /^(no|false)$/i.test(String(value))) return 'No';
  return '';
}

function explicitYesNo(value) {
  if (value === true || value === false) return yesNo(value);
  if (/^(yes|no|true|false)$/i.test(String(value || '').trim())) return yesNo(value);
  return '';
}
