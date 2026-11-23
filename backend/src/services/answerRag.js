import {declarationAnswer,declarationKey} from './applicationDeclarations.js';
import { questionKey } from '../models/applicationAnswerModel.js';
import { llmShouldSkip } from './applyPassport.js';
import { countryFromLocation, fieldForLabel, looksLikeLocation, profileFields } from './playbookTemplate.js';

export function chunkText(text, size = 500) {
  const chunks = [];
  for (const para of String(text || '').split(/\n+/).map((row) => row.trim()).filter(Boolean)) {
    if (para.length <= size) {
      chunks.push(para);
      continue;
    }
    for (let index = 0; index < para.length; index += size) {
      chunks.push(para.slice(index, index + size));
    }
  }
  return chunks;
}

export function retrieveChunks(query, chunks, limit = 4) {
  const terms = tokenize(queryText(query));
  const wantLocation = /location|city/i.test(query || '');
  return (chunks || [])
    .map((chunk) => {
      let score = terms.filter((term) => chunk.toLowerCase().includes(term)).length;
      if (wantLocation && hasPlaceName(chunk)) score += 3;
      return { chunk, score };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.chunk.length - b.chunk.length)
    .slice(0, limit)
    .map((row) => row.chunk);
}

const HIGH_CONFIDENCE = 0.75;

const PROFILE_KEYS = new Set([
  'first_name', 'last_name', 'email', 'phone', 'linkedin_url', 'github_url',
  'portfolio_url', 'default_resume', 'resume_path', 'location', 'work_auth',
  'gender', 'veteran_status', 'disability_status', 'race', 'current_title',
  'current_company', 'needs_sponsorship', 'country', 'preferred_name',
  'open_to_relocation', 'hispanic', 'work_eligible', 'how_did_you_hear',
  'expected_salary', 'over_18', 'non_compete', 'years_experience',
  'available_to_start',
]);

export function formatAnswerValue(value, field = '') {
  if (value == null) return '';
  if (Array.isArray(value)) {
    return value.map((row) => formatAnswerValue(row, field)).filter(Boolean).join('; ');
  }
  if (typeof value === 'object') {
    if (Object.prototype.hasOwnProperty.call(value, 'confidence') || Object.prototype.hasOwnProperty.call(value, 'value')) {
      const confidence = Number(value.confidence);
      if (Number.isFinite(confidence) && confidence < HIGH_CONFIDENCE) return '';
      return formatAnswerValue(value.value ?? value.answer ?? value.text, field);
    }
    const title = String(value.title || value.role || value.job_title || '').trim();
    const company = String(value.company || value.employer || '').trim();
    return [title, company].filter(Boolean).join(' at ');
  }
  const text = String(value).trim();
  if (!text || /\[object Object\]/i.test(text)) return '';
  const key = String(field || '').replace(/^profile\./, '');
  if (text === key || text === `profile.${key}` || PROFILE_KEYS.has(text)) return '';
  return text.length > 160 ? text.slice(0, 160) : text;
}

export function proposeFromSources({ questions = [], profile = {}, resumeText = '' } = {}) {
  const result=Object.fromEntries(Object.entries({
    ...guessFromResume(questions, resumeText),
    ...guessFromProfile(questions, profile),
  }).flatMap(([label, value]) => {
    const text = formatAnswerValue(value, fieldForLabel(label));
    return text ? [[label, text]] : [];
  }));
  for(const question of questions){if(!declarationKey(question.label))continue;const answer=declarationAnswer(question.label,profile);if(answer)result[question.label]=answer.value;else delete result[question.label];}
  return result;
}

export function composePlaybookAnswers({
  questions = [],
  profile = {},
  resumeText = '',
  memory = {},
} = {}) {
  const guessed = proposeFromSources({ questions, profile, resumeText });
  const fields = profileFields(profile);
  const out = {};
  for (const row of questions || []) {
    const field = row.field && row.field!=='hitl'?row.field:fieldForLabel(row.label);
    const mapped = field && field !== 'hitl' ? formatAnswerValue(fields[field], field) : '';
    const mem = formatAnswerValue(
      memory[questionKey(row.label)] || memory[row.label],
      field,
    );
    const value = mapped || mem || guessed[row.label] || '';
    if (value) out[row.label] = value;
  }
  return out;
}

export async function proposePlaybookAnswers({
  questions = [],
  profile = {},
  resumeText = '',
  chat,
} = {}) {
  const proposed = { ...proposeFromSources({ questions, profile, resumeText }) };
  const missing = (questions || []).filter((row) => (
    !String(proposed[row.label] || '').trim()
    && !llmShouldSkip(row.label, row.field) && !declarationKey(row.label)
  ));
  if (!missing.length || !chat) return proposed;
  const chunks = chunkText(resumeText);
  const snippets = [...new Set(missing.flatMap((row) => (
    retrieveChunks(`${row.label} ${row.options?.join(' ') || ''}`, chunks, 3)
  )))].slice(0, 8);
  try {
    const reply = await chat({
      messages: [{
        role: 'user',
        content: [
          'Fill job-application questions using ONLY the profile and resume snippets.',
          'Return a JSON object whose keys are the exact question labels.',
          'Each value may be a string or {"value":"...","confidence":0-1}.',
          'Only use confidence >= 0.75 when the answer is clearly present. Otherwise use "".',
          'If the answer is not clearly present, use "". Do not invent employers, visas, or demographics.',
          `Profile: ${JSON.stringify(profileFields(profile))}`,
          `Resume snippets:\n${snippets.join('\n---\n')}`,
          `Questions:\n${missing.map((row) => `- ${row.label}${row.options?.length ? ` options: ${row.options.join(' | ')}` : ''}`).join('\n')}`,
        ].join('\n\n'),
      }],
    });
    Object.assign(proposed, parseProposedAnswers(reply?.message?.content, missing));
  } catch {
    // Heuristic answers still apply when the chat model is down.
  }
  return Object.fromEntries(Object.entries(proposed).filter(([, value]) => String(value || '').trim()));
}

function guessFromProfile(questions, profile) {
  const fields = profileFields(profile);
  const out = {};
  for (const row of questions || []) {
    const field = row.field && row.field!=='hitl'?row.field:fieldForLabel(row.label);
    const mapped = field && field !== 'hitl' ? String(fields[field] || '').trim() : '';
    const guessed = guessKnownQuestion(row.label, fields, row.options);
    const value = matchOption(row.options, mapped) || guessed || mapped;
    if (value) out[row.label] = value;
  }
  return out;
}

function guessKnownQuestion(label, fields, options = []) {
  const text = String(label || '');
  if (/at least 18|18 years or older/i.test(text)) {
    return matchOption(options, fields.over_18) || fields.over_18 || '';
  }
  if (/legally authorized|authorized to work|eligible to work/i.test(text)) {
    return matchOption(options, fields.work_eligible) || fields.work_eligible || '';
  }
  if (/require.*sponsor|need.*sponsor|visa.*sponsor|immigration support/i.test(text)) {
    return matchOption(options, fields.needs_sponsorship) || fields.needs_sponsorship;
  }
  if (/^country\b|country of residence/i.test(text)) {
    return matchOption(options, fields.country)
      || matchOption(options, 'United States')
      || matchOption(options, 'United States of America')
      || fields.country
      || 'United States';
  }
  if (/hispanic|latino/i.test(text)) {
    return matchOption(options, fields.hispanic)
      || matchOption(options, 'Decline to self-identify')
      || 'Decline to self-identify';
  }
  if (/veteran/i.test(text)) {
    return matchOption(options, fields.veteran_status)
      || matchOption(options, 'I am not a protected veteran')
      || matchOption(options, 'Decline to self-identify')
      || fields.veteran_status;
  }
  if (/\bgender\b/i.test(text)) {
    return matchOption(options, fields.gender)
      || matchOption(options, 'Decline to self-identify')
      || fields.gender;
  }
  if (/\brace\b|ethnicity/i.test(text)) {
    return matchOption(options, fields.race)
      || matchOption(options, 'Decline to self-identify')
      || fields.race;
  }
  return '';
}

function matchOption(options, wanted) {
  const text = String(wanted || '').trim();
  if (!text) return '';
  const list = (options || []).map((row) => String(row || '').trim()).filter(Boolean);
  if (!list.length) return text;
  const want = text.toLowerCase();
  const exact = list.find((row) => row.toLowerCase() === want);
  if (exact) return exact;
  const nested = list
    .filter((row) => want.includes(row.toLowerCase()) && row.length >= 3)
    .sort((a, b) => b.length - a.length);
  if (nested[0]) return nested[0];
  return list.find((row) => row.toLowerCase().includes(want)) || '';
}

function guessFromResume(questions, resumeText) {
  const text = String(resumeText || '');
  const out = {};
  const location = locationFromText(text);
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || '';
  const phone = text.match(/\b(?:\+1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/)?.[0] || '';
  const linkedin = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+\/?/i)?.[0] || '';
  for (const row of questions || []) {
    const field = row.field && row.field!=='hitl'?row.field:fieldForLabel(row.label);
    if (field === 'location' && location) out[row.label] = location;
    if (field === 'country' && location) {
      const country = countryFromLocation(location);
      out[row.label] = matchOption(row.options, country) || country;
    }
    if (field === 'email' && email) out[row.label] = email;
    if (field === 'phone' && phone) out[row.label] = phone;
    if (field === 'linkedin_url' && linkedin) out[row.label] = linkedin;
  }
  return out;
}

function locationFromText(text) {
  for (const line of String(text || '').split(/\n+/)) {
    const match = line.match(
      /\b([A-Z][a-zA-Z]+(?:[ \t]+[A-Z][a-zA-Z]+)*),[ \t]*([A-Z]{2}|[A-Z][a-zA-Z]+),[ \t]*(United States|USA|Canada|India|United Kingdom)\b/,
    );
    if (!match) continue;
    const country = /united states|usa/i.test(match[3]) ? 'United States' : match[3];
    const value = `${match[1]}, ${match[2]}, ${country}`;
    if (looksLikeLocation(value)) return value;
  }
  return '';
}

function queryText(query) {
  const extra = [];
  if (/title|role|position/i.test(query || '')) extra.push('engineer', 'developer', 'manager', 'writer', 'experience', 'professional');
  if (/company|employer/i.test(query || '')) extra.push('experience', 'intern');
  if (/location|city/i.test(query || '')) extra.push('address', 'state', 'country');
  return `${query || ''} ${extra.join(' ')}`.trim();
}

function hasPlaceName(chunk) {
  return /,\s*[A-Z]/.test(chunk || '')
    || /\b(united states|usa|canada|india|united kingdom)\b/i.test(chunk || '');
}

function parseProposedAnswers(content, questions = []) {
  const json = String(content || '').match(/\{[\s\S]*\}/)?.[0];
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    const allowed = new Set(questions.map((row) => row.label));
    return Object.fromEntries(Object.entries(parsed).flatMap(([label, value]) => {
      if (!allowed.has(label)) return [];
      const question = questions.find((row) => row.label === label);
      const text = formatAnswerValue(value, question?.field || fieldForLabel(label));
      return text ? [[label, text]] : [];
    }));
  } catch {
    return {};
  }
}

function tokenize(value) {
  return String(value || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length > 2 && !STOP.has(term));
}

const STOP = new Set(['the', 'and', 'for', 'you', 'are', 'this', 'that', 'with', 'from', 'have', 'your', 'select']);
