import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { listJobLinks } from '../models/jobLinkModel.js';

const ACTOR = 'NDli5o5pYKW1atJAY';
const ACTIVE = new Set(['READY', 'RUNNING', 'TIMING-OUT', 'ABORTING']);
// Platforms the apply engine has been manually verified end-to-end against, plus the
// major enterprise ATS vendors and big-name employer career sites the admin wants
// surfaced first. Jobs on other platforms are still pickable (any genuine application
// URL qualifies) -- this flags which ones are known-good vs. unverified so the UI can
// give the admin a heads-up on what to double-check, AND (see normalizeResults' default
// sort) pushes them to the front of the results: a long tail of lightly-tested, one-off
// platforms filling up maxItems ahead of known-good ones is what was landing unreliable
// jobs on the dashboard and driving repeated stuck-apply debugging.
const ATS_DOMAINS = [
  // Primary ATS vendors.
  'greenhouse.io', 'lever.co', 'ashbyhq.com', 'myworkdayjobs.com', 'myworkdaysite.com',
  'successfactors.com', 'successfactors.eu', 'icims.com', 'adp.com',
  'taleo.net', 'oraclecloud.com',
  // Big-name employers running their own bespoke career site instead of a third-party ATS.
  'amazon.jobs', 'careers.microsoft.com', 'careers.google.com', 'jobs.apple.com',
  'metacareers.com', 'jobs.netflix.com',
];
const TTL_MS = 30 * 60_000;
const MAX_SEARCHES = 100;

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const MAX_JOB_TITLES = 5;

const textFields = {
  location: '', country: 'United States', jobType: '',
  experienceLevel: '', datePosted: '', sortBy: 'relevance',
};
const choices = {
  jobType: ['', 'full-time', 'part-time', 'contract', 'internship', 'freelance', 'temporary'],
  experienceLevel: ['', 'intern', 'entry', 'mid', 'senior', 'lead', 'executive'],
  datePosted: ['', '24h', '3d', '7d', '14d', '30d'],
  sortBy: ['relevance', 'date', 'salary'],
};
const booleanFields = { remoteOnly: false, includeCompanyDetails: true, includeSalary: true };

function parseJobTitles(value) {
  return [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))];
}

export function normalizeCareerSearchFilters(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('Provide a search filter object.');
  const allowed = ['keyword', ...Object.keys(textFields), ...Object.keys(booleanFields), 'maxItems', 'sources', 'companies'];
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw invalid('An unsupported search filter was supplied.');
  }
  const filters = {};
  const keyword = Object.hasOwn(body, 'keyword') ? body.keyword : 'Software Engineer';
  if (typeof keyword !== 'string' || keyword.length > 300) throw invalid('Invalid keyword.');
  if (parseJobTitles(keyword).length > MAX_JOB_TITLES) throw invalid(`Use up to ${MAX_JOB_TITLES} job titles.`);
  filters.keyword = keyword.trim();
  for (const [key, fallback] of Object.entries(textFields)) {
    const value = Object.hasOwn(body, key) ? body[key] : fallback;
    if (typeof value !== 'string' || value.length > 200) throw invalid(`Invalid ${key}.`);
    filters[key] = value.trim();
    if (choices[key] && !choices[key].includes(filters[key])) throw invalid(`Invalid ${key}.`);
  }
  for (const [key, fallback] of Object.entries(booleanFields)) {
    const value = Object.hasOwn(body, key) ? body[key] : fallback;
    if (typeof value !== 'boolean') throw invalid(`Invalid ${key}.`);
    filters[key] = value;
  }
  filters.maxItems = Object.hasOwn(body, 'maxItems') ? body.maxItems : 20;
  if (!Number.isInteger(filters.maxItems) || filters.maxItems < 1 || filters.maxItems > 50) {
    throw invalid('Result limit must be an integer from 1 to 50.');
  }
  const sources = Object.hasOwn(body, 'sources') ? body.sources : [];
  if (!Array.isArray(sources) || sources.length > 20 || sources.some((source) =>
    typeof source !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,49}$/.test(source))) {
    throw invalid('Use valid ATS source IDs.');
  }
  filters.sources = [...new Set(sources)].sort();
  // Separate from `sources` (ATS platform IDs like "greenhouse"/"lever") -- the actor's
  // sources filter silently matches nothing for an employer name, so a company like
  // "amazon" or "google" has to go through its own companies_include input instead.
  const companies = Object.hasOwn(body, 'companies') ? body.companies : [];
  if (!Array.isArray(companies) || companies.length > 20 || companies.some((company) =>
    typeof company !== 'string' || !company.trim() || company.length > 100)) {
    throw invalid('Use valid company names.');
  }
  filters.companies = [...new Set(companies.map((company) => company.trim()))].sort();
  return filters;
}

function actorInput(filters) {
  const recency = { '24h': '1 day ago', '3d': '3 days ago', '7d': '7 days ago', '14d': '14 days ago', '30d': '30 days ago' };
  const location = [filters.location, filters.country].filter(Boolean).join(', ');
  const queries = parseJobTitles(filters.keyword);
  return {
    ...(queries.length && { queries, search_description: false }),
    ...(location && { locations: [location] }),
    ...(filters.sources.length && { sources: filters.sources }),
    ...(filters.companies.length && { companies_include: filters.companies }),
    ...(filters.jobType && { employment_types: [filters.jobType] }),
    ...(filters.experienceLevel && { experience_levels: [filters.experienceLevel] }),
    ...(filters.datePosted && { posted_after: recency[filters.datePosted] }),
    ...(filters.remoteOnly && { work_models: ['remote'] }),
    page_size: filters.maxItems,
    include_company_details: filters.includeCompanyDetails,
  };
}

function publicUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      !url.hostname.includes('.') || /^\d+(?:\.\d+){3}$/.test(url.hostname) ||
      /\.(?:localhost|local|internal)$/.test(url.hostname)) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

function canonicalUrl(value) {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  if (url.pathname !== '/') url.pathname = url.pathname.replace(/\/$/, '');
  return url.href;
}

function knownAts(value) {
  const host = new URL(value).hostname;
  return ATS_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

const clean = (value) => typeof value === 'string' ? value.trim() || null : null;
const amount = (value) => Number.isFinite(value) ? value : null;
const identity = (value) => typeof value === 'number' && Number.isFinite(value) ? String(value) : clean(value);

function normalizeResults(items, filters, savedJobs) {
  const saved = new Map();
  for (const { url } of savedJobs) {
    if (publicUrl(url)) saved.set(canonicalUrl(url), url);
  }
  const rows = [];
  const seen = new Set();
  for (const item of items) {
    const title = clean(item?.title) || clean(item?.normalized_title);
    const applicationUrl = publicUrl(item?.apply_url);
    const listingUrl = publicUrl(item?.listing_url);
    if (!title || (!applicationUrl && !listingUrl)) continue;
    const urls = [listingUrl, applicationUrl].filter(Boolean);
    const source = clean(item.source);
    const externalId = identity(item.external_id);
    const id = identity(item.id);
    const keys = urls.map(canonicalUrl);
    if (id) keys.push(`jobo:${id}`);
    if (source && externalId) keys.push(`${source}:${externalId}`);
    if (keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));
    const locations = Array.isArray(item.locations) ? item.locations : [];
    const location = [...new Set(locations.map((place) =>
      clean(place) || [clean(place?.city), clean(place?.region), clean(place?.country)].filter(Boolean).join(', ')).filter(Boolean))].join(' · ');
    const { min, max, currency, period } = item.compensation || {};
    rows.push({
      id: id || keys[0], title, company: clean(item.company?.name) || clean(item.company),
      companyLogoUrl: publicUrl(item.company?.logo_url), location: location || null,
      source, employmentType: clean(item.employment_type), experienceLevel: clean(item.experience_level),
      workplaceType: clean(item.workplace_type), postedDate: clean(item.date_posted), description: clean(item.description),
      salary: filters.includeSalary && (amount(min) !== null || amount(max) !== null)
        ? { min: amount(min), max: amount(max), currency: clean(currency), period: clean(period) }
        : null,
      listingUrl, applicationUrl,
      linkStatus: !applicationUrl || (listingUrl && keys[0] === keys[1]) ? 'listing_only' : 'ats_candidate',
      verifiedAts: Boolean(applicationUrl) && knownAts(applicationUrl),
      savedUrl: keys.map((key) => saved.get(key)).find(Boolean) || null,
    });
  }
  if (filters.sortBy === 'date') {
    const posted = (row) => Date.parse(row.postedDate) || 0;
    rows.sort((a, b) => posted(b) - posted(a));
  } else if (filters.sortBy === 'salary' && filters.includeSalary) {
    const salary = (row) => row.salary?.max ?? row.salary?.min ?? -1;
    rows.sort((a, b) => salary(b) - salary(a));
  } else {
    // Default ("relevance") ordering only -- an explicit date/salary sort is a deliberate
    // admin choice and stays exactly that, unreordered by platform. Stable sort keeps the
    // provider's own relevance order intact within each group.
    rows.sort((a, b) => (a.verifiedAts === b.verifiedAts) ? 0 : a.verifiedAts ? -1 : 1);
  }
  return rows.slice(0, filters.maxItems);
}

export function createCareerSiteSearch({
  fetchImpl = (...args) => fetch(...args), getToken = () => process.env.APIFY_TOKEN?.trim(),
  getSavedJobs = listJobLinks, pollMs = 2500, timeoutMs = 180_000,
} = {}) {
  const searches = new Map();
  const inFlight = new Map();

  async function execute(search, token) {
    const deadline = Date.now() + timeoutMs;
    async function request(endpoint, options) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('The job search timed out.');
      const signal = AbortSignal.timeout(Math.min(30_000, remaining));
      let response;
      try {
        response = await fetchImpl(`https://api.apify.com/v2/${endpoint}`, {
          ...options,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          signal, redirect: 'error',
        });
      } catch {
        throw new Error(signal.aborted ? 'The job search timed out.' : 'Could not reach the job provider.');
      }
      if ([401, 403].includes(response.status)) throw new Error('The job provider rejected the server credentials.');
      if (response.status === 429) throw new Error('The job provider is rate limiting searches. Try again later.');
      if (!response.ok) throw new Error('The job provider could not complete the request.');
      try { return await response.json(); }
      catch { throw new Error('The job provider returned an unreadable response.'); }
    }

    // One actor run: start it, poll until it finishes, fetch its dataset. Returns the raw
    // (not yet normalized/deduped) items.
    async function runOnce(input, limit) {
      const start = await request(`actors/${ACTOR}/runs?timeout=120`, {
        method: 'POST', body: JSON.stringify(input),
      });
      let run = start?.data;
      if (typeof run?.id !== 'string' || !run.id) throw new Error('The job provider did not return a run ID.');
      const runId = encodeURIComponent(run.id);
      while (ACTIVE.has(run?.status)) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error('The job search timed out.');
        await delay(Math.min(remaining, pollMs));
        run = (await request(`actor-runs/${runId}`))?.data;
      }
      if (run?.status === 'TIMED-OUT') throw new Error('The job search timed out.');
      if (run?.status !== 'SUCCEEDED' || typeof run.defaultDatasetId !== 'string' || !run.defaultDatasetId) {
        throw new Error('The job provider did not finish the search.');
      }
      const dataset = await request(`datasets/${encodeURIComponent(run.defaultDatasetId)}/items?limit=${limit}&clean=true`);
      if (!Array.isArray(dataset)) throw new Error('The job provider returned an invalid dataset.');
      return dataset.slice(0, limit);
    }

    try {
      const limit = search.filters.maxItems;
      let dataset;
      // Confirmed live: the provider's own "sources" and "companies_include" filters
      // combine as AND within one run, not OR -- "workday/greenhouse/ashby/lever" sources
      // plus "amazon/google/meta/microsoft" companies in a SINGLE request came back with
      // almost nothing, because those mega-employers essentially never post through those
      // specific ATS platforms, and a single combined request can only ever ask for their
      // intersection. An admin wanting jobs from either group (these platforms, OR these
      // companies) has no way to express that to the provider in one call -- so when both
      // filters are set, this runs two separate searches (sources-only, companies-only)
      // in parallel and merges their raw results before the existing dedup/sort pass below,
      // instead of asking the provider for an AND it was never going to satisfy.
      if (search.filters.sources.length && search.filters.companies.length) {
        const bySources = { ...search.filters, companies: [] };
        const byCompanies = { ...search.filters, sources: [] };
        const [sourceRows, companyRows] = await Promise.all([
          runOnce(actorInput(bySources), limit),
          runOnce(actorInput(byCompanies), limit),
        ]);
        dataset = [...sourceRows, ...companyRows];
      } else {
        dataset = await runOnce(actorInput(search.filters), limit);
      }
      let rows;
      try { rows = normalizeResults(dataset, search.filters, getSavedJobs()); }
      catch { throw new Error('Could not prepare the job search results.'); }
      Object.assign(search.view, {
        status: 'completed', jobs: rows, resultCount: rows.length, partial: rows.length < limit,
      });
    } catch (error) {
      Object.assign(search.view, { status: 'failed', error: error.message });
    } finally {
      search.finishedAt = Date.now();
      inFlight.delete(search.key);
    }
  }

  return {
    start(user, body) {
      if (user?.role !== 'admin') throw invalid('Admin access required.', 403);
      const filters = normalizeCareerSearchFilters(body);
      const key = JSON.stringify([user.email, filters]);
      const existing = inFlight.get(key);
      if (existing) return existing.view;
      const token = getToken();
      if (!token) throw invalid('Live job search requires APIFY_TOKEN on the server.', 503);
      for (const [id, search] of searches) {
        if (search.finishedAt && Date.now() - search.finishedAt >= TTL_MS) searches.delete(id);
      }
      if (searches.size >= MAX_SEARCHES) {
        const finished = [...searches].find(([, search]) => search.finishedAt);
        if (!finished) throw invalid('Too many job searches are running. Try again shortly.', 429);
        searches.delete(finished[0]);
      }
      const searchId = randomUUID();
      const search = { key, owner: user.email, filters, view: { searchId, status: 'pending', requestedCount: filters.maxItems } };
      searches.set(searchId, search);
      inFlight.set(key, search);
      void execute(search, token);
      return search.view;
    },
    get(user, id) {
      if (user?.role !== 'admin') throw invalid('Admin access required.', 403);
      const search = searches.get(id);
      if (!search || search.owner !== user.email || (search.finishedAt && Date.now() - search.finishedAt >= TTL_MS)) {
        throw invalid('Job search not found or expired.', 404);
      }
      return search.view;
    },
  };
}

export const careerSiteSearch = createCareerSiteSearch();
