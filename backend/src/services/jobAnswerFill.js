import {declarationAnswer,declarationKey} from './applicationDeclarations.js';
import {assembleCustomerApplicationContext} from './customerApplicationContext.js';
import { answersFor, questionKey, upsertAnswers } from '../models/applicationAnswerModel.js';
import { isHumanOnlyQuestion } from './applyPassport.js';
import { getJobGaps, getJobPicks } from './jobPickService.js';
import { chatDeepSeek, chatOllama } from './ollamaChat.js';
import { profileFields } from './playbookTemplate.js';
import { listCustomers } from './profileService.js';
import { ensureIndex, retrieveContext } from './profileRagService.js';
import { extractResumeText } from './resumeText.js';
import { scoreForCustomer, optimizeResume } from './resumeOptimizeService.js';

const FILL_WARNING = 'Could not fill these answers. Try Fill with AI again.';
const RESUME_CHAR_LIMIT = 8000;
const ANSWER_CHAR_LIMIT = 500;

const TOPIC_STOP = new Set([
  'the', 'and', 'for', 'this', 'that', 'with', 'your', 'you', 'have', 'has', 'are',
  'was', 'were', 'please', 'confirm', 'describe', 'required', 'role', 'industry',
  'currently', 'provided', 'application', 'true', 'accurate', 'all', 'information',
  'certify', 'checking', 'box', 'consent', 'experience', 'required', 'into',
]);

export function isHybridOfficeQuestion(label) {
  const text = String(label || '');
  return /hybrid (role|position|job|work)|come into the office|required to come into|in[- ]office .{0,40}days?|office .{0,40}(four|4|five|5) days|based in san francisco or new york/i.test(text);
}

export function isAcknowledgementQuestion(label) {
  const text = String(label || '');
  if (isHybridOfficeQuestion(text)) return false;
  return /by checking this box|\bi consent\b|consent to|\bi agree to (the )?(terms|privacy)|privacy policy|terms of (use|service)|i have read and|\backnowledg|\bi certify\b|true and accurate|i understand that|confirm receipt of/i.test(text);
}

// Background/compliance screening questions (government ties, conflicts of interest, insider
// referrals, political/military connections). These are not found in a resume -- they are
// near-universal "No" for an outside applicant with no disclosed special connection, the same
// way identityAnswer() defaults veteran/disability status absent other information.
export function isBackgroundDeclarationQuestion(label) {
  const text = String(label || '');
  return /government official|public office|civil service/i.test(text)
    || /conflict of interest/i.test(text)
    || /close relative of a government official/i.test(text)
    || /referred to this (position|role|job) by a senior leader|decision-?maker/i.test(text)
    || /significant financial interest/i.test(text);
}

export function yesLikeOption(options = []) {
  const list = (options || []).map((row) => String(row || '').trim()).filter(Boolean);
  if (!list.length) return '';
  return list.find((row) => /^(yes|i agree|agree|accept|i acknowledge|acknowledged)$/i.test(row))
    || list.find((row) => /^yes\b/i.test(row))
    || list.find((row) => /\bi agree\b|\baccept\b|\backnowledg/i.test(row))
    || '';
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchStoredOption(options, wanted) {
  const text = String(wanted || '').trim();
  if (!text) return '';
  const list = (options || []).map((row) => String(row || '').trim()).filter(Boolean);
  if (!list.length) return text;
  const want = text.toLowerCase();
  const exact = list.find((row) => row.toLowerCase() === want);
  if (exact) return exact;
  const asWord = list
    .filter((row) => row.length >= 2 && new RegExp(`\\b${escapeRegExp(row)}\\b`, 'i').test(text))
    .sort((a, b) => b.length - a.length);
  return asWord[0] || '';
}

export function hybridJustification(profile = {}) {
  const reloc = profile.open_to_relocation === true
    || /^(yes|true)$/i.test(String(profile.open_to_relocation ?? ''));
  if (reloc) {
    return 'Yes. I am open to relocation and can work this hybrid role four days a week in San Francisco or New York.';
  }
  return 'Yes. I can work this hybrid role four days a week in San Francisco or New York.';
}

function declineOption(options = []) {
  return (options || []).find((row) => (
    /decline|prefer not|do not wish|don't wish|not to (say|identify|self)/i.test(String(row))
  )) || '';
}

function identityAnswer(question, profile) {
  const options = question.options || [];
  const fields = profileFields(profile);
  const label = question.label || '';

  if (/sexual orientation/i.test(label)) {
    return declineOption(options) || (options.length ? '' : 'Decline to self-identify');
  }
  if (/i identify as\b/i.test(label)) {
    return matchStoredOption(options, fields.gender) || declineOption(options) || (options.length ? '' : fields.gender);
  }
  if (/\bgender\b/i.test(label) && !/sexual/i.test(label)) {
    if (fields.gender) return options.length ? matchStoredOption(options, fields.gender) || '' : fields.gender;
    return declineOption(options) || '';
  }
  if (/veteran/i.test(label)) {
    if (!options.length) return fields.veteran_status || 'I am not a protected veteran';
    // Look for an option that explicitly declines or says "not a veteran"
    return options.find((o) => /\bnot\b/i.test(o) && /veteran/i.test(o))
      || (fields.veteran_status ? matchStoredOption(options, fields.veteran_status) : '')
      || declineOption(options)
      || '';
  }
  if (/disabilit/i.test(label)) {
    if (!options.length) return fields.disability_status || 'I do not have a disability';
    return options.find((o) => /\bnot?\b/i.test(o) && /disabilit/i.test(o))
      || (fields.disability_status ? matchStoredOption(options, fields.disability_status) : '')
      || declineOption(options)
      || '';
  }
  if (/\brace\b|ethnicity/i.test(label)) {
    if (fields.race) return options.length ? matchStoredOption(options, fields.race) || '' : fields.race;
    return declineOption(options) || '';
  }
  if (/reside|where do you live|current (city|residence)/i.test(label)) {
    return matchStoredOption(options, fields.location) || fields.location || fields.country || '';
  }
  return '';
}

export function ruleAnswerFor(question = {}, profile = {}) {
  const declaration=declarationAnswer(question.label,profile);if(declaration)return question.options?.length?matchStoredOption(question.options,declaration.value)||'':declaration.value;
  if(declarationKey(question.label))return '';
  const options = question.options || [];
  if (isHybridOfficeQuestion(question.label)) {
    if (options.length) return yesLikeOption(options) || matchStoredOption(options, 'Yes') || 'Yes';
    return hybridJustification(profile);
  }
  if (isAcknowledgementQuestion(question.label) || (question.role === 'checkbox' && /consent|agree|acknowledge|terms|certify/i.test(question.label || ''))) {
    if (options.length) return yesLikeOption(options) || matchStoredOption(options, 'Yes') || 'Yes';
    return 'Yes';
  }
  if (isBackgroundDeclarationQuestion(question.label)) {
    if (options.length) return options.find((row) => /^no\b/i.test(row)) || matchStoredOption(options, 'No') || '';
    return 'No';
  }
  return identityAnswer(question, profile);
}

function topicTokens(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/\*+$/g, '')
    .replace(/[_]+/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && !TOPIC_STOP.has(word));
}

function topicScore(left, right) {
  if (!left.length || !right.length) return 0;
  const other = new Set(right);
  let inter = 0;
  let strong = 0;
  for (const word of left) {
    if (!other.has(word)) continue;
    inter += 1;
    if (word.length >= 4) strong += 1;
  }
  if (!inter) return 0;
  if (inter < 2 && !strong) return 0;
  return inter / Math.min(left.length, right.length);
}

function adaptReusedValue(question, value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const options = question.options || [];
  if (options.length) {
    return matchStoredOption(options, text)
      || (text.length > 8 ? yesLikeOption(options) : '');
  }
  if (/^(yes|no|i agree|accept)$/i.test(text) && /describe|experience with/i.test(question.label || '')) {
    return '';
  }
  return text.slice(0, ANSWER_CHAR_LIMIT);
}

export function reuseSavedAnswer(question = {}, savedAnswers = {}) {
  const label = question.label || '';
  // These are always re-derived deterministically from the profile/declaration rules, never
  // reused from a stored value -- a short single-token saved label (e.g. "years_experience")
  // can otherwise look like a near-perfect fuzzy match against a long compliance question that
  // happens to share one common word, producing a nonsense reused answer.
  if (declarationKey(label) || isBackgroundDeclarationQuestion(label) || isAcknowledgementQuestion(label)) return '';
  const key = questionKey(label);
  const exact = String(savedAnswers[label] || savedAnswers[key] || '').trim();
  if (exact) return adaptReusedValue(question, exact);

  const want = topicTokens(label);
  let best = '';
  let bestScore = 0;
  const seen = new Set();
  for (const [savedLabel, value] of Object.entries(savedAnswers || {})) {
    const text = String(value || '').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const score = topicScore(want, topicTokens(savedLabel));
    if (score > bestScore) {
      bestScore = score;
      best = text;
    }
  }
  if (bestScore >= 0.5 && best) return adaptReusedValue(question, best);
  return '';
}

function fillableQuestions(questions = []) {
  return (questions || []).filter((row) => (
    row.kind !== 'resume'
    && !isHumanOnlyQuestion(row.label)
  ));
}

function savedLabelMap(savedAnswers = {}) {
  const out = {};
  for (const [key, value] of Object.entries(savedAnswers)) {
    if (!String(value || '').trim()) continue;
    if (/^[a-z0-9_]+$/.test(key) && !key.includes(' ')) continue;
    out[key] = value;
  }
  return out;
}

function normalizeLabel(label) {
  return String(label || '')
    .trim()
    .replace(/[.?!:]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function chatAnswerText(value) {
  if (typeof value === 'object' && value) {
    return String(value.value ?? value.answer ?? value.text ?? '').trim();
  }
  return String(value ?? '').trim();
}

function extractJsonObject(content) {
  const text = String(content || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const raw = (fenced || text).trim();
  return raw.match(/\{[\s\S]*\}/)?.[0] || '';
}

function parseChatAnswers(content, questions = []) {
  const json = extractJsonObject(content);
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    const unused = new Map(Object.entries(parsed).map(([label, value]) => [label, chatAnswerText(value)]));
    const answers = {};
    for (const question of questions) {
      const exact = unused.get(question.label);
      if (exact) {
        unused.delete(question.label);
        answers[question.label] = exact.slice(0, ANSWER_CHAR_LIMIT);
        continue;
      }
      const want = normalizeLabel(question.label);
      const match = [...unused.entries()].find(([label, value]) => value && normalizeLabel(label) === want);
      if (!match) continue;
      unused.delete(match[0]);
      answers[question.label] = match[1].slice(0, ANSWER_CHAR_LIMIT);
    }
    return answers;
  } catch {
    return {};
  }
}

async function proposeFromResumeChat({ questions, profile, resumeText, savedAnswers, chat, ragContext = null, image = null }) {
  if (!questions.length || !chat) return {};

  const parts = [
    ragContext
      ? [
          'IMPORTANT: Answer ONLY from the profile context provided for each question below.',
          'Do not use any knowledge from the internet or from your training data.',
          'If the answer cannot be found in the context, respond with "Not specified".',
        ].join('\n')
      : 'Answer these job-application questions the way an admin would, using ONLY this customer\u2019s profile, resume, and saved answers.',
    'Return raw JSON only. No markdown fences. Keys must be the exact question labels.',
    'For yes/no skill or experience confirmations, answer Yes when the resume supports it.',
    'For "describe your experience" questions, write a short paragraph from the resume. Do not leave those empty.',
    'If the field has options, pick one option. Do not invent employers, visas, or demographics that are not in the sources.',
    `First-hand customer application context: ${JSON.stringify(assembleCustomerApplicationContext(profile,savedAnswers))}`,
    `Saved answers: ${JSON.stringify(savedLabelMap(savedAnswers))}`,
  ];

  if (ragContext) {
    const qBlocks = questions.map((row) => {
      const ctx = String(ragContext[row.label] || '').trim() || '(no profile context found for this question)';
      const optionsPart = row.options?.length ? `\nOptions: ${row.options.join(' | ')}` : '';
      return `Question: "${row.label}"${optionsPart}\nContext:\n${ctx}`;
    }).join('\n\n---\n\n');
    parts.push(`Questions and their profile context:\n\n${qBlocks}`);
  } else {
    const resume = String(resumeText || '').trim().slice(0, RESUME_CHAR_LIMIT);
    parts.push(`Resume:\n${resume || '(none)'}`);
    parts.push(`Questions:\n${questions.map((row) => `- ${row.label}${row.options?.length ? ` options: ${row.options.join(' | ')}` : ''}`).join('\n')}`);
  }

  // A screenshot of the actual page, attached when one's available (an unfamiliar ATS's
  // odd layout, a duplicate-looking label, or a custom widget that doesn't map cleanly to
  // a role/option list is exactly what text alone can't disambiguate). The image shows
  // live field STATE (filled vs empty) -- masked over, so don't read filled-in values off
  // it; use it only to understand layout, grouping, and which of these labels refers to
  // which control.
  if (image) {
    parts.push('A screenshot of the current page is attached. Field values are masked for privacy -- use the image only to understand the page\'s layout and which label refers to which control, not to read any typed-in values.');
  }

  const promptText = parts.join('\n\n');
  const content = image
    ? [{ type: 'text', text: promptText }, { type: 'image_url', image_url: { url: `data:image/png;base64,${image}` } }]
    : promptText;
  const reply = await chat({
    maxTokens: 1200,
    messages: [{ role: 'user', content }],
  });
  return parseChatAnswers(reply?.message?.content, questions);
}

export async function proposeJobAnswers({
  questions = [],
  profile = {},
  resumeText = '',
  savedAnswers = {},
  ragContext = null,
  chat,
  image = null,
} = {}) {
  const answers = {};
  const leftover = [];
  for (const question of fillableQuestions(questions)) {
    const reused = reuseSavedAnswer(question, savedAnswers);
    if (reused) {
      answers[question.label] = reused;
      continue;
    }
    const ruled = ruleAnswerFor(question, profile);
    if (ruled) {
      answers[question.label] = ruled;
      continue;
    }
    leftover.push(question);
  }

  let chatFailed = false;
  if (leftover.length && chat) {
    let proposed = {};
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const still = leftover.filter((row) => !String(proposed[row.label] || '').trim());
      if (!still.length) break;
      try {
        proposed = {
          ...proposed,
          ...await proposeFromResumeChat({
            questions: still,
            profile,
            resumeText,
            savedAnswers,
            chat,
            ragContext,
            image,
          }),
        };
      } catch {
        // retry once; leftover warning is set below if still empty
      }
    }
    for (const question of leftover) {
      let value = String(proposed[question.label] || '').trim();
      if (question.options?.length) value = matchStoredOption(question.options, value);
      if (value) answers[question.label] = value;
    }
    chatFailed = leftover.some((row) => !String(answers[row.label] || '').trim());
  } else if (leftover.length) {
    chatFailed = true;
  }

  return {
    answers,
    warning: chatFailed ? FILL_WARNING : '',
  };
}

// Propose answers for gap fields (labels with no saved answer) during fill reiteration.
// Saves proposed answers to the customer so later jobs reuse them without another LLM call.
export async function proposeGapAnswers(person, gapQuestions, { chat, image } = {}) {
  if (!gapQuestions?.length) return { answers: {}, warning: '' };

  // Build RAG context per gap field (best-effort; fall back to full resume on error).
  let contextByLabel = null;
  try {
    await ensureIndex(person);
    contextByLabel = {};
    for (const q of gapQuestions) {
      contextByLabel[q.label] = await retrieveContext(person, q.label);
    }
  } catch {
    contextByLabel = null; // will fall back to raw resumeText in proposeJobAnswers
    console.log('[rag] fallback: embedding unavailable');
  }

  const resumeText = extractResumeText(person.default_resume || person.resume_path);
  const savedAnswers = person.id ? answersFor(person.id) : {};
  const proposed = await proposeJobAnswers({
    questions: gapQuestions,
    profile: person,
    resumeText,
    savedAnswers,
    ragContext: contextByLabel,
    chat: chat || defaultFillChat,
    image,
  });
  const toSave = Object.entries(proposed.answers || {})
    .filter(([, v]) => String(v || '').trim())
    .map(([label, value]) => ({ label, value }));
  if (toSave.length && person.id) {
    upsertAnswers(person.id, toSave, 'ai');
  }
  return { answers: proposed.answers, warning: proposed.warning };
}

async function defaultFillChat(opts = {}) {
  const first = await chatDeepSeek({ ...opts, maxTokens: 1200 });
  if (String(first?.message?.content || '').trim()) return first;
  return chatOllama({ ...opts, maxTokens: 1200 });
}

export async function fillJobAnswers(user, body = {}, { chat } = {}) {
  const gaps = getJobGaps(user, { url: body.url, email: body.email });
  const person = listCustomers().find((row) => row.email === gaps.email);
  if (!person) {
    const error = new Error('That customer is not in the list');
    error.status = 404;
    throw error;
  }
  const resumeText = extractResumeText(person.default_resume || person.resume_path);
  const savedAnswers = person.id ? answersFor(person.id) : {};
  const proposed = await proposeJobAnswers({
    questions: gaps.missing,
    profile: person,
    resumeText,
    savedAnswers,
    chat: chat || defaultFillChat,
  });
  return {
    email: person.email,
    answers: proposed.answers,
    warning: proposed.warning,
  };
}

// Fill every incomplete customer's missing answers with AI in one shot.
// Saves answers that were successfully proposed, then returns the refreshed snapshot.
export async function fillAllProfiles(user, { url } = {}, { chat } = {}) {
  const snapshot = getJobPicks(user, url);
  if (snapshot.needs_check) {
    const error = new Error("Read this job's questions first");
    error.status = 400;
    throw error;
  }

  const incomplete = snapshot.customers.filter((row) => !row.eligible && !row.gate_rejected);
  const allCustomers = listCustomers();
  const fill_results = [];

  for (const row of incomplete) {
    const gaps = getJobGaps(user, { url, email: row.email });

    // All gaps are resume uploads — AI cannot fill those.
    const needsResumeOnly = gaps.missing.length > 0 && gaps.missing.every((q) => q.kind === 'resume');
    if (needsResumeOnly) {
      fill_results.push({
        email: row.email,
        name: row.name,
        filled: 0,
        now_eligible: false,
        needs_manual: gaps.missing.map((q) => q.label),
        warning: 'Needs a resume — upload manually.',
      });
      continue;
    }

    try {
      const result = await fillJobAnswers(user, { url, email: row.email }, { chat });
      const person = allCustomers.find((p) => p.email === row.email);

      // Save every answer the AI produced.
      const toSave = Object.entries(result.answers || {})
        .filter(([, v]) => String(v || '').trim())
        .map(([label, value]) => ({ label, value }));
      if (toSave.length && person?.id) {
        upsertAnswers(person.id, toSave, 'ai');
      }

      // Re-fetch gaps after saving to see what (if anything) is still missing.
      const afterGaps = getJobGaps(user, { url, email: row.email });
      fill_results.push({
        email: row.email,
        name: row.name,
        filled: toSave.length,
        now_eligible: afterGaps.eligible,
        needs_manual: afterGaps.missing.map((q) => q.label),
        proposed_answers: result.answers || {},
        warning: result.warning || '',
      });
    } catch (err) {
      fill_results.push({
        email: row.email,
        name: row.name,
        filled: 0,
        now_eligible: false,
        needs_manual: gaps.missing.map((q) => q.label),
        proposed_answers: {},
        warning: String(err?.message || 'Failed to fill — try again.'),
      });
    }
  }

  return {
    ...getJobPicks(user, url), // refreshed snapshot with updated eligibility
    fill_results,
  };
}

// Optimize resumes for every eligible-but-not-yet-optimized customer in one shot.
export async function optimizeAllProfiles(user, { url } = {}, { chat } = {}) {
  const snapshot = getJobPicks(user, url);
  if (snapshot.needs_check) {
    const error = new Error("Read this job's questions first");
    error.status = 400;
    throw error;
  }

  // Only customers who are eligible and whose optimize status is "ready"
  const toOptimize = snapshot.customers.filter((row) => row.eligible && row.optimize?.status === 'ready');
  const optimize_results = [];

  for (const row of toOptimize) {
    try {
      // Score first — runs hard gates + caches LLM relevance if not already cached.
      const scored = await scoreForCustomer(user, { url, email: row.email }, { chat });
      if (scored.rejected) {
        optimize_results.push({
          email: row.email,
          name: row.name,
          status: 'rejected',
          reason: scored.rejection_reason || scored.warning || '',
        });
        continue;
      }
      // Optimize the resume.
      const result = await optimizeResume(user, { url, email: row.email }, { chat });
      optimize_results.push({
        email: row.email,
        name: row.name,
        status: 'optimized',
        ats_before: result.ats_before,
        ats_after: result.ats_after,
      });
    } catch (err) {
      optimize_results.push({
        email: row.email,
        name: row.name,
        status: 'error',
        error: String(err?.message || 'Could not optimize resume.'),
      });
    }
  }

  return {
    ...getJobPicks(user, url), // refreshed snapshot with updated optimize statuses
    optimize_results,
  };
}
