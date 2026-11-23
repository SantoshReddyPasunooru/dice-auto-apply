import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getJobDescription as readStoredDescription, saveJobDescription } from '../models/jobDescriptionModel.js';
import * as jobResumePrepModel from '../models/jobResumePrepModel.js';
import * as jobAssessmentModel from '../models/jobAssessmentModel.js';
import { chatDeepSeek, chatOllama } from './ollamaChat.js';
import { assessRoleRelevance } from './resumeRelevanceService.js';
import { runHardGates } from './jobEligibilityGates.js';
import { extractResumeText } from './resumeText.js';
import { listCustomers } from './profileService.js';
import * as jobLinkModel from '../models/jobLinkModel.js';
import { normalizeJobUrl } from './jobLinkService.js';
import { patchDocxBullets, buildPlainDocx } from './resumeDocx.js';

const TECH_PHRASES = [
  'machine learning', 'deep learning', 'computer vision', 'natural language processing',
  'prompt engineering', 'ads ranking', 'feature engineering', 'large language model',
  'retrieval augmented', 'agentic ai', 'data pipeline', 'model serving', 'a/b testing',
];

const TECH_TERMS = new Set([
  'python', 'sql', 'tableau', 'excel', 'aws', 'gcp', 'azure', 'kubernetes', 'k8s',
  'docker', 'kafka', 'spark', 'pandas', 'numpy', 'pytorch', 'tensorflow', 'keras',
  'react', 'node', 'javascript', 'typescript', 'java', 'golang', 'scala', 'rust',
  'llm', 'llms', 'rag', 'sft', 'rlhf', 'grpc', 'graphql', 'airflow', 'dbt',
  'snowflake', 'redshift', 'postgres', 'postgresql', 'mysql', 'mongodb', 'redis',
  'elasticsearch', 'terraform', 'linux', 'git', 'hadoop', 'hive', 'looker',
  'powerbi', 'sas', 'matlab', 'cuda', 'sklearn', 'huggingface', 'langchain',
  'langgraph', 'autogen', 'ranking', 'targeting', 'mlops', 'devops', 'sagemaker',
  'bigquery', 'databricks', 'presto', 'flink', 'xgboost', 'lightgbm', 'bert',
  'nlp', 'etl', 'elt', 'rest', 's3', 'ec2', 'lambda', 'pytorch', 'api',
  'kubernetes', 'excel',
]);

const KEYWORD_ALIASES = new Map([
  ['ml', 'machine learning'], ['machine learning', 'ml'],
  ['dl', 'deep learning'], ['deep learning', 'dl'],
  ['nlp', 'natural language processing'], ['natural language processing', 'nlp'],
  ['cv', 'computer vision'], ['computer vision', 'cv'],
  ['k8s', 'kubernetes'], ['kubernetes', 'k8s'],
  ['sklearn', 'scikit-learn'], ['scikit-learn', 'sklearn'],
  ['js', 'javascript'], ['javascript', 'js'],
  ['ts', 'typescript'], ['typescript', 'ts'],
  ['ci/cd', 'continuous integration'],
]);

function resolveKeyword(keyword) {
  const alias = KEYWORD_ALIASES.get(String(keyword || '').toLowerCase());
  return alias ? [keyword, alias] : [keyword];
}

function requireAdmin(user) {
  if (user?.role !== 'admin') {
    const error = new Error('Only an admin can optimize a resume');
    error.status = 403;
    throw error;
  }
}

function requireJob(rawUrl) {
  const url = normalizeJobUrl(rawUrl);
  const job = url ? jobLinkModel.getJobLink(url) : null;
  if (!job) {
    const error = new Error('Pick a job first');
    error.status = 400;
    throw error;
  }
  return job;
}

function requireCustomer(email) {
  const wanted = String(email || '').trim().toLowerCase();
  const person = listCustomers().find((row) => row.email === wanted);
  if (!person) {
    const error = new Error('That customer is not in the list');
    error.status = 404;
    throw error;
  }
  return person;
}

export function getJobDescription(jobUrl) {
  return readStoredDescription(normalizeJobUrl(jobUrl) || jobUrl);
}

export function savePastedDescription(user, body = {}) {
  requireAdmin(user);
  const job = requireJob(body.url);
  const description = String(body.description || '').trim();
  if (!description) {
    const error = new Error('Paste the job description first.');
    error.status = 400;
    throw error;
  }
  return saveJobDescription(job.url, {
    title: body.title || job.title || '',
    description,
  });
}

function matchesKeyword(blob, keyword) {
  const needle = String(keyword || '').toLowerCase();
  if (!needle) return false;
  if (needle.includes(' ') || needle.includes('/')) return blob.includes(needle);
  return new RegExp(`(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(blob);
}

function hasKeyword(blob, keyword) {
  return resolveKeyword(keyword).some((k) => matchesKeyword(blob, k));
}

export function technicalKeywords(text) {
  let rest = String(text || '').toLowerCase();
  const found = [];
  for (const phrase of TECH_PHRASES) {
    if (rest.includes(phrase)) {
      found.push(phrase);
      rest = rest.split(phrase).join(' ');
    }
  }
  const words = rest.replace(/[^a-z0-9.+#]+/g, ' ').split(/\s+/).filter(Boolean);
  for (const word of words) {
    const norm = word.replace(/^\.+|\.+$/g, '');
    if (TECH_TERMS.has(norm) && !found.includes(norm)) found.push(norm);
  }
  return found;
}

export function tokenize(text) {
  return technicalKeywords(text);
}

function parseKeywordTiers(jdText, keywords) {
  const text = String(jdText || '').toLowerCase();
  const required = new Set();
  const preferred = new Set();

  const REQUIRED_RE = /(required|must have|minimum qualifications?|requirements):/gi;
  const PREFERRED_RE = /(preferred|nice to have|plus|bonus|desired):/gi;

  const tiers = [];
  let m;
  REQUIRED_RE.lastIndex = 0;
  while ((m = REQUIRED_RE.exec(text)) !== null) tiers.push({ pos: m.index, kind: 'required' });
  PREFERRED_RE.lastIndex = 0;
  while ((m = PREFERRED_RE.exec(text)) !== null) tiers.push({ pos: m.index, kind: 'preferred' });
  tiers.sort((a, b) => a.pos - b.pos);

  if (!tiers.length) {
    for (const kw of keywords) preferred.add(kw);
    return { required, preferred };
  }

  for (const kw of keywords) {
    const kwLower = kw.toLowerCase();
    let assigned = false;
    for (let i = tiers.length - 1; i >= 0; i--) {
      const { pos, kind } = tiers[i];
      const window = text.slice(pos, pos + 300);
      if (window.includes(kwLower)) {
        if (kind === 'required') required.add(kw);
        else preferred.add(kw);
        assigned = true;
        break;
      }
    }
    if (!assigned) preferred.add(kw);
  }

  return { required, preferred };
}

function keywordDepth(bullets, keyword) {
  const count = bullets.filter((b) => hasKeyword(b.toLowerCase(), keyword)).length;
  if (count >= 2) return 1.3;
  if (count === 1) return 1.0;
  return 0;
}

export function atsScore(resumeText, jdText, skills = '') {
  const want = technicalKeywords(jdText);
  if (!want.length) return 0;
  const blob = `${resumeText || ''} ${skills || ''}`.toLowerCase();
  const { required, preferred } = parseKeywordTiers(jdText, want);

  if (!required.size) {
    const hit = want.filter((keyword) => hasKeyword(blob, keyword)).length;
    return Math.round((100 * hit) / want.length);
  }

  const REQUIRED_W = 2.0;
  const PREFERRED_W = 1.0;
  const MAX_DEPTH = 1.3;
  const maxScore = required.size * REQUIRED_W * MAX_DEPTH + preferred.size * PREFERRED_W * MAX_DEPTH;
  if (maxScore === 0) return 0;

  const bullets = extractBullets(resumeText);
  let actual = 0;
  for (const kw of required) {
    if (hasKeyword(blob, kw)) actual += REQUIRED_W * Math.max(keywordDepth(bullets, kw), 1.0);
  }
  for (const kw of preferred) {
    if (hasKeyword(blob, kw)) actual += PREFERRED_W * Math.max(keywordDepth(bullets, kw), 1.0);
  }
  return Math.round(100 * actual / maxScore);
}

export function missingTechnicalKeywords(resumeText, jdText, skills = '') {
  const blob = `${resumeText || ''} ${skills || ''}`.toLowerCase();
  return technicalKeywords(jdText).filter((keyword) => !hasKeyword(blob, keyword));
}

// Keywords that appear in the resume blob but in fewer than 2 bullets.
// Depth < 1.3 means the ATS score is leaving points on the table even though
// the keyword is not technically "missing".
function shallowKeywords(resumeText, jdText, skills) {
  const blob = `${resumeText || ''} ${skills || ''}`.toLowerCase();
  const bullets = extractBullets(resumeText);
  return technicalKeywords(jdText).filter(
    (kw) => hasKeyword(blob, kw) && keywordDepth(bullets, kw) < 1.3,
  );
}

const WORK_START = /^(professional experience|work experience|employment history|projects?)$/i;
const WORK_END = /^(education|certifications?|awards|technical skills|skills|professional summary|summary)\b/i;
const WORK_META = /^(client|role|responsibilities|company|title|employer|location)\s*:/i;

export function isBullet(line) {
  return /^\s*(?:[-•*●]|--)\s+\S/.test(String(line || ''))
    || /^\s*\d+[.)]\s+\S/.test(String(line || ''));
}

function headingKey(line) {
  return String(line || '').trim().replace(/:+\s*$/, '');
}

export function extractBullets(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  let inWork = false;
  for (const line of lines) {
    const trimmed = headingKey(line);
    if (!trimmed) continue;
    if (WORK_START.test(trimmed)) {
      inWork = true;
      continue;
    }
    if (WORK_END.test(trimmed)) {
      inWork = false;
      continue;
    }
    if (isBullet(line)) {
      out.push(line);
      continue;
    }
    if (inWork && !WORK_META.test(trimmed) && trimmed.length > 40) {
      out.push(line);
    }
  }
  return out;
}

// Matches date ranges: "Jan 2020 – Present", "2019 - 2022", "Aug 2021 - July 2022", etc.
const SECTION_DATE_RE = /(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?\d{4}\s*[-–—]\s*(?:Present|(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?\d{4})/i;
// Pipe-separated meta lines: "Role | Company | 2020 - 2022" or "Client: Acme | Role: Engineer"
const PIPE_SEP_RE = /^[^|]+\|[^|]+/;

// Like extractBullets but also records section/role/period context for each bullet.
// Uses a forward-scanning rolling-context approach so every bullet under the same
// heading gets the same key, regardless of how many bullets precede it in that block.
export function extractBulletsWithContext(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  let inWork = false;
  // Rolling context — updated whenever we encounter a non-bullet heading line
  let curSection = '';
  let curRole = '';
  let curPeriod = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = headingKey(line);       // trailing colons stripped
    const original = line.trim();           // original (with trailing colon intact)
    if (!trimmed) continue;

    if (WORK_START.test(trimmed)) {
      inWork = true;
      // Top-level work-section heading ("Professional Experience", "Projects") resets context
      curSection = trimmed;
      curRole = '';
      curPeriod = '';
      continue;
    }
    if (WORK_END.test(trimmed)) {
      inWork = false;
      continue;
    }

    if (isBullet(line)) {
      out.push({ line, section: curSection, role: curRole, period: curPeriod });
      continue;
    }

    if (inWork) {
      // Non-bullet line inside a work section — update rolling context.
      // Check WORK_META against the original line (trailing colon still present) so that
      // "Responsibilities:" doesn't lose its colon via headingKey and fall through as a heading.
      if (WORK_META.test(original)) {
        const colon = original.indexOf(':');
        const label = original.slice(0, colon).trim();
        let val = original.slice(colon + 1).trim();
        // Strip any embedded date range from the value
        // ("Client: Optum    May 2024 – Present" → val = "Optum", date extracted separately)
        const dateMatch = val.match(SECTION_DATE_RE);
        if (dateMatch) {
          curPeriod = dateMatch[0];
          val = val.slice(0, val.indexOf(dateMatch[0])).trim();
        }
        if (/^(client|employer|company)$/i.test(label) && val) {
          curSection = val;
          curRole = '';
          if (!dateMatch) curPeriod = ''; // reset unless we just extracted one
        } else if (/^(role|title|position)$/i.test(label) && val) curRole = val;
        // "Responsibilities:", "Location:", etc. → skip, no heading update
        continue;
      }

      if (PIPE_SEP_RE.test(trimmed)) {
        // "Acme Health | Healthcare AI/ML Engineer | Jan 2020–Present"
        const parts = trimmed.split('|').map((p) => p.trim());
        curSection = parts[0] || curSection;
        curRole = parts[1] || '';
        curPeriod = parts[2] || curPeriod;
        continue;
      }

      if (SECTION_DATE_RE.test(trimmed)) {
        curPeriod = trimmed;
        continue;
      }

      // Short non-bullet line (< 80 chars): new sub-heading — role title, employer, project name
      if (trimmed.length < 80) {
        curSection = trimmed;
        curRole = '';
        curPeriod = '';
        continue;
      }
      // Long prose line (≥ 80 chars): description/summary text, not a heading —
      // emit as a "bullet" (same as extractBullets) but with current context
      out.push({ line, section: curSection, role: curRole, period: curPeriod });
    }
  }
  return out;
}

export function frozenTokens(text) {
  const bullets = new Set(extractBullets(text));
  const tokens = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!bullets.has(line) && line.trim()) tokens.push(line.trim());
  }
  const extras = String(text || '').match(
    /\b(?:https?:\/\/\S+|[\w.+-]+@[\w.-]+\.\w{2,}|(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4}\s*[-–]\s*(?:Present|\d{4}))\b/gi,
  ) || [];
  return [...new Set([...tokens, ...extras.map((row) => row.trim()).filter(Boolean)])];
}

function keepsFrozen(original, next) {
  return frozenTokens(original).every((token) => String(next || '').includes(token));
}

export function applyBulletChanges(originalText, proposedBullets, { maxChange } = {}) {
  const originalBullets = extractBullets(originalText);
  const cap = maxChange ?? Math.max(1, Math.round(originalBullets.length * 0.25));
  let text = String(originalText || '');
  let changed = 0;
  originalBullets.forEach((line, index) => {
    const wanted = proposedBullets[index];
    if (!wanted || wanted === line || changed >= cap) return;
    const trial = text.replace(line, wanted);
    if (!keepsFrozen(originalText, trial)) return;
    text = trial;
    changed += 1;
  });
  return keepsFrozen(originalText, text) ? text : originalText;
}

function parseChatChanges(content) {
  const json = String(content || '').match(/\{[\s\S]*\}/)?.[0];
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    const rows = Array.isArray(parsed.changes) ? parsed.changes : [];
    return rows.flatMap((row) => {
      const from = String(row?.from || row?.original || '').trim();
      const to = String(row?.to || row?.next || row?.text || '').trim();
      const op = String(row?.op || 'extend').trim().toLowerCase();
      return from && to && from !== to ? [{ op, from, to }] : [];
    });
  } catch {
    return [];
  }
}

function normalizeLine(line) {
  return String(line || '').replace(/\s+/g, ' ').trim();
}

function proposedFromChanges(originalText, changes) {
  const bullets = extractBullets(originalText);
  const byFrom = new Map(changes.map((row) => [normalizeLine(row.from), row.to]));
  return bullets.map((line) => byFrom.get(normalizeLine(line)) || line);
}

export async function scoreForCustomer(user, body = {}, { chat } = {}) {
  requireAdmin(user);
  const job = requireJob(body.url);
  const person = requireCustomer(body.email);
  const resumeFile = person.default_resume || person.resume_path;
  const resumeText = extractResumeText(resumeFile) || (resumeFile && fs.existsSync(resumeFile)
    ? fs.readFileSync(resumeFile, 'utf8')
    : '');
  const posting = getJobDescription(job.url);
  const description = String(posting?.description || '');
  const hasJd = Boolean(description.trim());
  const prepared_path = preparedPathFor(job.url, person.email);
  const skills = person.skills || '';
  if (!String(resumeText || '').trim()) {
    return {
      email: person.email,
      ats: null,
      has_resume: false,
      has_jd: hasJd,
      description,
      prepared_path,
      job_title: posting?.title || job.title || '',
      warning: 'This person needs a resume first.',
    };
  }
  if (!hasJd) {
    return {
      email: person.email,
      ats: null,
      has_resume: true,
      has_jd: false,
      description: '',
      prepared_path,
      job_title: posting?.title || job.title || '',
      warning: 'Could not read this job. Check this job again or paste the job description.',
    };
  }

  // === HARD ELIGIBILITY GATES (deterministic — no LLM) ===
  const hardGate = runHardGates(person, description);
  if (hardGate.rejected) {
    jobAssessmentModel.upsertAssessment(job.url, person.email, {
      relevance_score: 0,
      job_category: null,
      resume_category: null,
      rejection_reason: hardGate.reason,
      rejected: 1,
      background_mismatch: 0,
      mismatch_reason: null,
    });
    return {
      email: person.email,
      ats: null,
      has_resume: true,
      has_jd: true,
      description,
      prepared_path,
      job_title: posting?.title || job.title || '',
      warning: hardGate.reason,
      relevance_score: null,
      rejected: true,
      rejection_reason: hardGate.reason,
      background_mismatch: false,
    };
  }
  // === END HARD GATES ===

  const ats = atsScore(resumeText, description, skills);

  // Relevance assessment — use cache if available, otherwise call LLM
  let assessmentRow = jobAssessmentModel.getAssessment(job.url, person.email);
  if (!assessmentRow) {
    const result = await assessRoleRelevance(
      resumeText,
      posting?.title || job.title || '',
      description,
      skills,
      { chat },
    );
    jobAssessmentModel.upsertAssessment(job.url, person.email, result);
    assessmentRow = jobAssessmentModel.getAssessment(job.url, person.email);
    if (assessmentRow && assessmentRow.relevance_score < 25 && !assessmentRow.rejected) {
      jobAssessmentModel.setRejected(job.url, person.email, 1);
      assessmentRow = { ...assessmentRow, rejected: 1 };
    }
  }

  // Auto-reject when LLM detected a hard domain background mismatch
  if (assessmentRow && assessmentRow.background_mismatch && !assessmentRow.rejected) {
    jobAssessmentModel.setRejected(job.url, person.email, 1);
    assessmentRow = { ...assessmentRow, rejected: 1 };
  }

  const rejected = Boolean(assessmentRow?.rejected) || Boolean(assessmentRow?.background_mismatch);

  return {
    email: person.email,
    ats,
    has_resume: true,
    has_jd: true,
    description,
    prepared_path,
    warning: rejected ? (assessmentRow?.mismatch_reason || assessmentRow?.rejection_reason || '') : '',
    job_title: posting.title || job.title || '',
    relevance_score: assessmentRow?.relevance_score ?? null,
    rejected,
    rejection_reason: assessmentRow?.mismatch_reason || assessmentRow?.rejection_reason || null,
    background_mismatch: Boolean(assessmentRow?.background_mismatch),
  };
}

function preparedPathFor(jobUrl, email) {
  const row = jobResumePrepModel.latestPreparedJob(jobUrl, email);
  return row?.resume_path && fs.existsSync(row.resume_path) ? row.resume_path : '';
}

function safeFolder(value, fallback) {
  const text = String(value || '')
    .replace(/[<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || fallback;
}

// Local calendar date, not UTC -- toISOString() would show the wrong day for anyone west
// of UTC near midnight.
function localDateFolder(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function postingCompany(job, posting) {
  const company = String(job.company || '').trim();
  if (company && !/^(job-boards|boards|jobs|careers|apply|www|embed)$/i.test(company)) return company;
  try {
    const forName = new URL(job.url).searchParams.get('for');
    if (forName) return forName;
  } catch {
    // keep catalog company
  }
  return posting?.title || company || '';
}

function resumeSourceText(person) {
  const file = person.default_resume || person.resume_path;
  if (!file) return { file: '', text: '' };
  if (!fs.existsSync(file)) return { file, text: '' };
  const extracted = extractResumeText(file);
  if (extracted) return { file, text: extracted };
  try {
    return { file, text: fs.readFileSync(file, 'utf8') };
  } catch {
    return { file, text: '' };
  }
}

async function defaultChat(opts) {
  const first = await chatDeepSeek({ ...opts, maxTokens: 1200 });
  if (String(first?.message?.content || '').trim()) return first;
  return chatOllama({ ...opts, maxTokens: 1200 });
}

// Validate changes returned by the LLM before applying them to the resume.
// extend: every technical keyword present in `from` must still appear in `to`.
//         Any change that drops an existing keyword is discarded.
// swap:   `to` must be non-empty and `from` must be a real bullet in the resume.
function validateChanges(changes, resumeText) {
  const bulletSet = new Set(extractBullets(resumeText).map(normalizeLine));
  return changes.filter(({ op, from, to }) => {
    if (!from || !to || normalizeLine(from) === normalizeLine(to)) return false;
    if (op === 'swap') {
      return Boolean(to.trim()) && bulletSet.has(normalizeLine(from));
    }
    // extend (default): all technical keywords in `from` must survive in `to`
    const fromKeywords = technicalKeywords(from);
    const toBlob = to.toLowerCase();
    return fromKeywords.every((kw) => hasKeyword(toBlob, kw));
  });
}

function rankBulletsForOptimization(bullets) {
  const annotated = bullets.map((bullet) => {
    const techCount = technicalKeywords(bullet).length;
    if (techCount >= 3) return `[SKIP] ${bullet}`;
    if (techCount >= 1) return `[EXTEND] ${bullet}`;
    return `[SWAP] ${bullet}`;
  });
  // When every bullet is already tech-heavy, all would be [SKIP] and the LLM
  // would return nothing.  Promote all to [EXTEND] so it can still add depth.
  const allSkip = annotated.every((b) => b.startsWith('[SKIP]'));
  return allSkip ? bullets.map((b) => `[EXTEND] ${b}`) : annotated;
}

async function proposeChanges({ resumeText, jd, maxChange, chat, skills = '' }) {
  const missing = missingTechnicalKeywords(resumeText, jd, skills);
  const shallow = shallowKeywords(resumeText, jd, skills);
  // Nothing to do — every JD keyword is already present in 2+ bullets.
  if (!missing.length && !shallow.length) return [];

  const bullets = extractBullets(resumeText);
  const annotated = rankBulletsForOptimization(bullets);
  const missingLine = missing.length ? `Missing technical keywords to add:\n${missing.join(', ')}` : '';
  const shallowLine = shallow.length
    ? `Keywords needing more depth (appear in <2 bullets — weave into 1–2 more bullets where natural):\n${shallow.join(', ')}`
    : '';
  const reply = await chat({
    maxTokens: 1500,
    messages: [{
      role: 'user',
      content: [
        'You are a resume optimizer. Add missing technical keywords and deepen shallow ones in existing resume bullet points.',
        'Return ONLY JSON with this exact shape: {"changes":[{"op":"extend","from":"exact original line","to":"updated line"}]}',
        '',
        'RULES — follow every rule exactly:',
        '1. If both keyword lists are empty, return {"changes": []} immediately.',
        `2. Change at most ${maxChange} bullets. Leave all others exactly as they are.`,
        '3. Use op "extend" when the missing keyword fits naturally into the existing sentence.',
        '   — Keep EVERY technical keyword already in the original bullet. Do not remove or replace any.',
        '   — Only append or weave in the new keyword so the sentence still makes technical sense.',
        '   — Example extend: from "Built APIs using Python FastAPI" to "Built and deployed APIs using Python FastAPI and Kubernetes"',
        '4. Use op "swap" ONLY when the existing bullet is about something completely unrelated to the missing keyword and they cannot coexist.',
        '   — The "from" must be the WEAKEST (least technical) bullet in that employer block.',
        '   — The "to" must be a new sentence demonstrating the missing keyword using evidence from the same employer\'s work.',
        '   — Do not use swap just to avoid extending a sentence.',
        '5. Never invent employers, job titles, dates, or tools not present in the resume.',
        '6. Only add a keyword when the resume already shows related work in that area.',
        '7. Do not change names, phone numbers, emails, URLs, employer names, role titles, or dates.',
        '',
        missingLine,
        shallowLine,
        '',
        `Resume:\n${resumeText}`,
        '',
        `Bullets (focus your changes on [EXTEND] and [SWAP] lines only):\n${annotated.join('\n')}`,
      ].filter(Boolean).join('\n'),
    }],
  });
  const changes = parseChatChanges(reply?.message?.content);
  return validateChanges(changes, resumeText);
}

export async function optimizeResume(user, body = {}, { chat, onStatus } = {}) {
  requireAdmin(user);
  const job = requireJob(body.url);
  const person = requireCustomer(body.email);
  const posting = getJobDescription(job.url);
  const jd = String(posting?.description || '').trim();
  if (!jd) {
    const error = new Error('Could not read this job. Check this job again or paste the job description.');
    error.status = 400;
    throw error;
  }
  const source = resumeSourceText(person);
  if (!source.text.trim()) {
    const error = new Error('This person needs a resume first.');
    error.status = 400;
    throw error;
  }
  onStatus?.('creating');
  const skills = person.skills || '';
  const before = atsScore(source.text, jd, skills);
  const bullets = extractBullets(source.text);
  const maxChange = Math.max(1, Math.round(bullets.length * 0.25));
  const talk = chat || defaultChat;
  let nextText = source.text;
  try {
    let changes = await proposeChanges({
      resumeText: source.text,
      jd,
      maxChange,
      chat: talk,
      skills,
    });
    nextText = applyBulletChanges(source.text, proposedFromChanges(source.text, changes), { maxChange });
    let after = atsScore(nextText, jd, skills);
    if (after < 90) {
      const used = extractBullets(nextText).filter((row, index) => row !== bullets[index]).length;
      if (used < maxChange) {
        const extra = await proposeChanges({
          resumeText: nextText,
          jd,
          maxChange: maxChange - used,
          chat: talk,
          skills,
        });
        nextText = applyBulletChanges(nextText, proposedFromChanges(nextText, extra), {
          maxChange: maxChange - used,
        });
        after = atsScore(nextText, jd, skills);
      }
    }
  } catch (error) {
    if (error.status) throw error;
    const failed = new Error('Could not create the new resume. Try Optimize resume again.');
    failed.status = 400;
    throw failed;
  }

  onStatus?.('saving');
  const after = atsScore(nextText, jd, skills);

  // Collect the bullet changes that were actually applied so we can patch the
  // source .docx in-place rather than writing plain text.
  const originalBullets = extractBullets(source.text);
  const finalBullets = extractBullets(nextText);
  const originalWithCtx = extractBulletsWithContext(source.text);
  const appliedChanges = originalBullets
    .map((from, i) => {
      const to = finalBullets[i] ?? from;
      const ctx = originalWithCtx[i] || {};
      return { from, to, section: ctx.section || '', role: ctx.role || '', period: ctx.period || '' };
    })
    .filter(({ from, to }) => from !== to);

  const company = safeFolder(postingCompany(job, posting), 'this company');
  const role = safeFolder(posting?.title || job.title, 'this role');
  const personName = safeFolder(person.name || person.preferred_name, 'customer');
  const desktopRoot = body.desktopRoot || path.join(os.homedir(), 'Desktop');
  let folder = path.join(desktopRoot, 'CompanyApply', personName, localDateFolder(), `${company} - ${role}`);
  let resumePath = path.join(folder, `${personName}_Resume.docx`);
  // Confirmed live: two different job postings for the same company+title (an Artefact
  // role cross-posted via LinkedIn Job Wrapping and again on Artefact's own North America
  // careers page) land in this exact same folder/filename by default -- the second one
  // silently overwrites the first's resume (and, since the submission screenshot reuses
  // this same folder, its proof screenshot too, which is what actually surfaced this).
  // Give the second job its own folder instead of colliding with the first's.
  if (jobResumePrepModel.resumePathUsedByOtherJob(resumePath, job.url, person.email)) {
    const token = crypto.createHash('sha256').update(job.url).digest('hex').slice(0, 8);
    folder = path.join(desktopRoot, 'CompanyApply', personName, localDateFolder(), `${company} - ${role} (${token})`);
    resumePath = path.join(folder, `${personName}_Resume.docx`);
  }
  fs.mkdirSync(folder, { recursive: true });
  const sourceExt = path.extname(source.file || '').toLowerCase();
  if (sourceExt === '.docx' && source.file && fs.existsSync(source.file)) {
    patchDocxBullets(source.file, resumePath, appliedChanges);
  } else {
    buildPlainDocx(nextText, resumePath);
  }
  jobResumePrepModel.insertPreparedJob({
    job_url: job.url,
    job_title: posting?.title || job.title || '',
    company: postingCompany(job, posting),
    customer_email: person.email,
    customer_name: person.name || '',
    resume_path: resumePath,
    ats_before: before,
    ats_after: after,
  });
  return {
    email: person.email,
    resume_path: resumePath,
    ats_before: before,
    ats_after: after,
    default_resume: person.default_resume || person.resume_path || '',
    message: 'Resume saved to Desktop/CompanyApply.',
    changes: appliedChanges.map(({ from, to, section, role, period }) => ({ from, to, section, role, period })),
  };
}

export function openPreparedResume(user, body = {}, { opener } = {}) {
  requireAdmin(user);
  const job = requireJob(body.url);
  const person = requireCustomer(body.email);
  const row = jobResumePrepModel.latestPreparedJob(job.url, person.email);
  const file = row?.resume_path || '';
  if (!file || !fs.existsSync(file)) {
    const error = new Error('Could not open the new resume.');
    error.status = 404;
    throw error;
  }
  const openFile = opener || defaultOpenResume;
  openFile(file);
  return { resume_path: file };
}

function defaultOpenResume(file) {
  if (process.platform === 'darwin') execFileSync('open', [file]);
  else if (process.platform === 'win32') execFileSync('cmd', ['/c', 'start', '', file]);
  else execFileSync('xdg-open', [file]);
}

export function listPreparedJobs(query = {}) {
  return jobResumePrepModel.listPreparedJobs(query);
}

export { insertPreparedJob } from '../models/jobResumePrepModel.js';
