import * as applyRunModel from '../models/applyRunModel.js';
import { listCustomers } from './profileService.js';
import { recoverApplicationTimings } from './applicationPerformance.js';
import { listJobLinks } from '../models/jobLinkModel.js';
import { chatOllama } from './ollamaChat.js';

function requireAdmin(user, message) {
  if (user?.role !== 'admin') {
    const error = new Error(message);
    error.status = 403;
    throw error;
  }
}

function todayLocal() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().slice(0, 10);
}

function normalizeMatchText(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const EVIDENCE_VISION_SYSTEM_PROMPT = 'You are reading a screenshot of a job application confirmation or submission page. Identify the hiring company\'s name and the job title being applied for. Respond with ONLY a JSON object, no other text: {"company": "...", "title": "..."}. Use an empty string for anything you cannot read.';

// Reuses the exact same vision pipeline confirmSubmissionWithVision already uses to read a
// submission screenshot -- same model, same gating on STAGE_ONE_VISION_MODEL/
// OPENROUTER_API_KEY being configured, just asked a different question of the same kind of
// image (what job is this, not did it submit).
async function extractJobFromScreenshot({ buffer, mimetype }, chat = chatOllama) {
  if (!process.env.STAGE_ONE_VISION_MODEL || !process.env.OPENROUTER_API_KEY) return { company: '', title: '' };
  try {
    const answer = await chat({
      model: process.env.STAGE_ONE_VISION_MODEL,
      maxTokens: 150,
      fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(20000) }),
      messages: [
        { role: 'system', content: EVIDENCE_VISION_SYSTEM_PROMPT },
        { role: 'user', content: [
          { type: 'text', text: 'Extract the company name and job title from this screenshot.' },
          { type: 'image_url', image_url: { url: `data:${mimetype || 'image/png'};base64,${buffer.toString('base64')}` } },
        ] },
      ],
    });
    const parsed = JSON.parse(String(answer.message.content).replace(/^```(?:json)?\s*|\s*```$/g, ''));
    return { company: String(parsed.company || '').trim(), title: String(parsed.title || '').trim() };
  } catch {
    return { company: '', title: '' };
  }
}

// Matches a screenshot's vision-read company/title against this app's own saved job
// postings (job_links -- the same table every career-site search and apply flow draws
// from) to recover the real job_url/posted_date the screenshot alone never shows. Company
// is the primary, required signal (a logo/header reads far more reliably from a screenshot
// than an exact title string does) -- title match is a tie-breaker on top of it, since one
// company commonly has several saved postings at once.
function matchJobLink(links, { company, title }) {
  const wantCompany = normalizeMatchText(company);
  if (!wantCompany) return null;
  const wantTitle = normalizeMatchText(title);
  const wantTitleWords = new Set(wantTitle.split(' ').filter(Boolean));
  let best = null;
  let bestScore = 0;
  for (const link of links) {
    const linkCompany = normalizeMatchText(link.company);
    if (!linkCompany) continue;
    const companyMatches = linkCompany === wantCompany || linkCompany.includes(wantCompany) || wantCompany.includes(linkCompany);
    if (!companyMatches) continue;
    const linkTitle = normalizeMatchText(link.title);
    let score = 1;
    if (wantTitle && linkTitle) {
      if (linkTitle === wantTitle) score += 2;
      else {
        const overlap = linkTitle.split(' ').filter((word) => wantTitleWords.has(word)).length;
        score += overlap * 0.25;
      }
    }
    if (score > bestScore) { bestScore = score; best = link; }
  }
  return best;
}

// A customer's own "here's what we applied to for you today" report: every job that
// actually reached 'submitted' that calendar day, in the order it happened, each paired
// with its own saved screenshot proof (if one was captured). Deliberately scoped to
// 'submitted' only -- a failed or still-in-progress job isn't evidence of anything yet.
export function dailyReport(user, { email, date } = {}) {
  requireAdmin(user, 'Only an admin can run a report');
  const target = String(email || '').trim().toLowerCase();
  if (!target || !target.includes('@')) {
    const error = new Error('Pick a customer.');
    error.status = 400;
    throw error;
  }
  const person = listCustomers().find((row) => row.email === target);
  if (!person) {
    const error = new Error('That customer is not in the list');
    error.status = 404;
    throw error;
  }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : todayLocal();
  const rows = applyRunModel.listSubmittedRunsForDate(target, day);
  return {
    customer: { name: person.name || person.email, email: person.email },
    date: day,
    jobs: rows.map((row) => ({
      id: row.id,
      job_title: row.job_title || '',
      company: row.company || '',
      job_url: row.job_url || '',
      posted_date: row.posted_date || '',
      submitted_at: row.updated_at,
      has_screenshot: Boolean(row.screenshot_path),
    })),
  };
}

export function proofScreenshotPath(user, id) {
  requireAdmin(user, 'Only an admin can view application proof');
  return applyRunModel.getProofScreenshotPath(Number(id));
}

// The manually-curated counterpart to dailyReport above: instead of trusting apply_runs'
// own 'submitted' status (which a Lever job -- or anything else completed by hand outside
// this app's automation -- never reaches), this takes whatever screenshots the admin
// themselves gathered as proof, reads each one with a vision model to recover what job it
// shows, and matches that back to this app's own saved job postings (job_links) for the
// real job_url/posted_date a screenshot alone can't show. Nothing here is persisted --
// every call re-reads the uploaded files fresh, the same "ephemeral, regenerate any time"
// shape dailyReport already has.
export async function analyzeEvidenceReport(user, { email, date, files } = {}) {
  requireAdmin(user, 'Only an admin can run a report');
  const target = String(email || '').trim().toLowerCase();
  if (!target || !target.includes('@')) {
    const error = new Error('Pick a customer.');
    error.status = 400;
    throw error;
  }
  const person = listCustomers().find((row) => row.email === target);
  if (!person) {
    const error = new Error('That customer is not in the list');
    error.status = 404;
    throw error;
  }
  const images = (Array.isArray(files) ? files : []).filter((file) => /^image\//.test(file.mimetype || ''));
  if (!images.length) {
    const error = new Error('Upload a folder of screenshots first.');
    error.status = 400;
    throw error;
  }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : todayLocal();
  const links = listJobLinks();
  const jobs = [];
  for (const file of images) {
    const extracted = await extractJobFromScreenshot(file);
    const match = matchJobLink(links, extracted);
    jobs.push({
      id: jobs.length + 1,
      filename: file.originalname || '',
      job_title: match?.title || extracted.title || '',
      company: match?.company || extracted.company || '',
      job_url: match?.url || '',
      posted_date: match?.posted_date || '',
      matched: Boolean(match),
      screenshot: `data:${file.mimetype || 'image/png'};base64,${file.buffer.toString('base64')}`,
    });
  }
  return {
    customer: { name: person.name || person.email, email: person.email },
    date: day,
    jobs,
  };
}

// Lets an admin strike a wrongly-marked "submitted" job out of a report entirely -- e.g.
// one the submission-confirmation check mistook for a real success. Scoped to 'submitted'
// rows only (defensive: this report only ever lists those, but a stale id from an older
// fetch shouldn't be able to delete anything else). Deletes the run row itself, same as
// "Clear failed jobs" on the Dashboard -- it disappears from "Previously applied" there
// too, which is correct: if it wasn't a real submission, it shouldn't be remembered as one
// anywhere.
export function removeSubmittedRuns(user, { ids } = {}) {
  requireAdmin(user, 'Only an admin can remove report records');
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger))];
  if (!list.length) {
    const error = new Error('Pick at least one job to remove.');
    error.status = 400;
    throw error;
  }
  let removed = 0;
  for (const id of list) {
    const run = applyRunModel.getRunById(id);
    if (!run || run.status !== 'submitted') continue;
    recoverApplicationTimings(id);
    applyRunModel.deleteRun(id);
    removed += 1;
  }
  return { ok: true, removed };
}
