import * as jobLinkModel from '../models/jobLinkModel.js';
import { saveJobDescription } from '../models/jobDescriptionModel.js';

export function normalizeJobUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  let parsed;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return '';
  }
  if (!/^https?:$/i.test(parsed.protocol)) return '';
  if (!parsed.hostname.includes('.')) return '';
  parsed.hash = '';
  let href = parsed.href;
  if (parsed.pathname.length > 1 && href.endsWith('/')) href = href.slice(0, -1);
  return href;
}

const GENERIC_HOST = /^(job-boards|boards|jobs|careers|apply|www)$/i;

function guessCompany(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, '');
    const pathSeg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (/(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com)$/i.test(host) && pathSeg) {
      return pathSeg;
    }
    const first = host.split('.')[0] || '';
    if (GENERIC_HOST.test(first)) return pathSeg;
    return first;
  } catch {
    return '';
  }
}

function requireAdmin(user, message) {
  if (user?.role !== 'admin') {
    const error = new Error(message);
    error.status = 403;
    throw error;
  }
}

export function listJobLinks() {
  return jobLinkModel.listJobLinks();
}

export function saveJobLink(user, body = {}) {
  requireAdmin(user, 'Only an admin can save a job link');
  const url = normalizeJobUrl(body.url);
  if (!url) {
    const error = new Error('Paste a job link to save it');
    error.status = 400;
    throw error;
  }
  const title = String(body.title || '').trim();
  const company = String(body.company || '').trim() || guessCompany(url);
  const postedDate = String(body.postedDate || '').trim().slice(0, 100);
  const { inserted, row } = jobLinkModel.insertJobLink({ url, title, company, postedDate });
  // The job search provider (Apify) already hands back the full description with every
  // result -- capture it now, while it's free, instead of relying on a live page-scrape
  // later that fails outright for several ATS platforms (confirmed live: Paycor, Taleo,
  // SmartRecruiters never yield a readable description that way, which was silently
  // blocking resume optimization for every job on those platforms).
  if (String(body.description || '').trim()) saveJobDescription(url, { title, description: body.description });
  return { ...row, already_saved: !inserted };
}

export function saveJobLinks(user, body = {}) {
  requireAdmin(user, 'Only an admin can save job links');
  const entries = Array.isArray(body.jobs) ? body.jobs : [];
  if (!entries.length) {
    const error = new Error('Provide at least one job to save');
    error.status = 400;
    throw error;
  }
  if (entries.length > 50) {
    const error = new Error('Save up to 50 jobs at a time');
    error.status = 400;
    throw error;
  }
  const seen = new Set();
  const jobs = [];
  const descriptions = [];
  for (const entry of entries) {
    const url = normalizeJobUrl(entry?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = String(entry?.title || '').trim();
    const company = String(entry?.company || '').trim() || guessCompany(url);
    const postedDate = String(entry?.postedDate || '').trim().slice(0, 100);
    jobs.push({ url, title, company, postedDate });
    if (String(entry?.description || '').trim()) descriptions.push({ url, title, description: entry.description });
  }
  const { inserted } = jobs.length ? jobLinkModel.insertJobLinks(jobs) : { inserted: 0 };
  // Same reasoning as saveJobLink: capture the description the search provider already
  // gave us for each job, up front, instead of leaving resume optimization to depend on
  // a live page-scrape that several ATS platforms never successfully yield.
  for (const { url, title, description } of descriptions) saveJobDescription(url, { title, description });
  return { saved: jobs.length, inserted, already_saved: jobs.length - inserted };
}

export function clearJobLinks(user) {
  if (user?.role !== 'admin') {
    const error = new Error('Only an admin can clear saved jobs');
    error.status = 403;
    throw error;
  }
  const deleted = jobLinkModel.deleteAllJobLinks();
  return { deleted };
}
