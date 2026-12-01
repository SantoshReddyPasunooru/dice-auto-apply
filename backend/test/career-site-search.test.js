import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createCareerSiteSearch, normalizeCareerSearchFilters } from '../src/services/careerSiteSearch.js';

const admin = { role: 'admin', email: 'operator@example.test' };

async function settled(service, id) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const result = service.get(admin, id);
    if (result.status !== 'pending') return result;
    await delay(5);
  }
  assert.fail('Search remained pending');
}

test('validates the provider filters and preserves explicit false values', () => {
  assert.equal(normalizeCareerSearchFilters().maxItems, 20);
  assert.equal(normalizeCareerSearchFilters({ includeSalary: false }).includeSalary, false);
  assert.equal(normalizeCareerSearchFilters({ keyword: ' Engineer , Data Scientist ,Engineer' }).keyword, 'Engineer , Data Scientist ,Engineer');
  for (const body of [
    { maxItems: 51 }, { remoteOnly: 'false' }, { datePosted: 'week' }, { proxyEnabled: true }, { sources: ['x?y'] },
    { keyword: 'A, B, C, D, E, F' }, { companies: [''] }, { companies: 'amazon' },
  ]) {
    assert.throws(() => normalizeCareerSearchFilters(body), { status: 400 });
  }
});

// Employer names like "amazon"/"google" aren't ATS platform IDs -- the provider's own
// `sources` filter silently matches nothing for them, so they need their own filter that
// maps to a separate provider input (companies_include), not into `sources`.
test('company names go through their own filter, separate from ATS source', async () => {
  const calls = [];
  const service = createCareerSiteSearch({
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (calls.length === 1) return Response.json({ data: { id: 'run-b', status: 'SUCCEEDED', defaultDatasetId: 'data-b' } });
      return Response.json([]);
    },
    getToken: () => 'fixture-token', getSavedJobs: () => [], pollMs: 0,
  });
  const start = service.start(admin, { sources: ['greenhouse'], companies: [] });
  await settled(service, start.searchId);
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.sources, ['greenhouse']);
  assert.equal(body.companies_include, undefined);
});

// Confirmed live: the provider's own "sources" and "companies_include" combine as AND
// within one run -- "greenhouse" sources plus "amazon" companies in a single request asks
// for jobs that are BOTH, which came back nearly empty live since mega-employers like
// Amazon essentially never post through these ATS platforms. An admin picking both filters
// wants either group, not their intersection, and the provider has no way to express that
// in one call -- so this runs sources and companies as two separate searches and merges
// their results, instead of asking for an AND that was never going to find anything.
test('ATS source and Company combine as OR -- two separate provider searches, merged', async () => {
  const calls = [];
  const service = createCareerSiteSearch({
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.includes('/runs?')) {
        const body = JSON.parse(options.body);
        const key = body.sources ? 'sources' : 'companies';
        return Response.json({ data: { id: `run-${key}`, status: 'SUCCEEDED', defaultDatasetId: `data-${key}` } });
      }
      if (url.includes('data-sources/')) {
        return Response.json([{ title: 'Role A', apply_url: 'https://boards.greenhouse.io/x/jobs/1/apply', source: 'greenhouse', company: 'Gelber Group' }]);
      }
      if (url.includes('data-companies/')) {
        return Response.json([{ title: 'Role B', apply_url: 'https://amazon.jobs/jobs/2', source: 'amazonjobs', company: 'Amazon' }]);
      }
      return Response.json([]);
    },
    getToken: () => 'fixture-token', getSavedJobs: () => [], pollMs: 0,
  });
  const start = service.start(admin, { sources: ['greenhouse'], companies: ['amazon'] });
  const result = await settled(service, start.searchId);
  const runCalls = calls.filter((call) => call.url.includes('/runs?'));
  assert.equal(runCalls.length, 2);
  const bodies = runCalls.map((call) => JSON.parse(call.options.body));
  assert.ok(bodies.some((body) => body.sources?.length && !body.companies_include));
  assert.ok(bodies.some((body) => body.companies_include?.length && !body.sources));
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.jobs.map((job) => job.company).sort(), ['Amazon', 'Gelber Group']);
});

test('tracks one run, scopes results to the admin, and normalizes and deduplicates its own dataset', async () => {
  const listing = 'https://boards.greenhouse.io/company/jobs/123?gh_jid=123';
  const savedUrl = listing + '&utm_source=saved';
  const apply = 'https://boards.greenhouse.io/company/jobs/123/apply?gh_jid=123';
  const calls = [];
  const responses = [
    { data: { id: 'run-a', status: 'READY' } },
    { data: { id: 'run-a', status: 'SUCCEEDED', defaultDatasetId: 'data-a' } },
    [
      { id: 10, title: 'Senior Engineer', company: { name: 'Example', logo_url: 'https://images.jobo.world/logos/example.jpg' }, source: 'greenhouse',
        locations: [{ city: 'Chicago', region: 'IL' }], listing_url: listing, apply_url: apply,
        compensation: { min: 90000, max: 120000 }, external_id: '123', date_posted: '2026-11-01' },
      { id: 11, title: 'Duplicate', listing_url: listing + '&utm_medium=referral' },
      { id: 12, title: 'Other Engineer', listing_url: 'https://jobs.example.test/role', date_posted: '2026-11-02' },
      { id: 13, title: 'Invalid URL', apply_url: 'http://127.0.0.1:4000/jobs' },
      null,
    ],
  ];
  const service = createCareerSiteSearch({
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return Response.json(responses.shift());
    },
    getToken: () => 'fixture-token', getSavedJobs: () => [{ url: savedUrl }], pollMs: 0,
  });
  const filters = {
    keyword: 'Engineer', location: 'Chicago', country: 'United States', jobType: 'full-time',
    experienceLevel: 'senior', datePosted: '7d', sortBy: 'date', remoteOnly: true,
    includeCompanyDetails: false, includeSalary: false, sources: ['workday', 'greenhouse'], maxItems: 5,
  };
  const start = service.start(admin, filters);
  assert.equal(start.status, 'pending');
  assert.equal(service.start(admin, { ...filters, sources: [...filters.sources].reverse() }).searchId, start.searchId);
  assert.throws(() => service.get({ ...admin, email: 'other@example.test' }, start.searchId), { status: 404 });
  assert.throws(() => service.start({ role: 'customer' }, filters), { status: 403 });
  const result = await settled(service, start.searchId);
  assert.deepEqual(calls.map(({ url }) => new URL(url).pathname), [
    '/v2/actors/NDli5o5pYKW1atJAY/runs', '/v2/actor-runs/run-a', '/v2/datasets/data-a/items',
  ]);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    queries: ['Engineer'], search_description: false, locations: ['Chicago, United States'],
    sources: ['greenhouse', 'workday'], employment_types: ['full-time'], experience_levels: ['senior'],
    posted_after: '7 days ago', work_models: ['remote'], page_size: 5, include_company_details: false,
  });
  assert.equal(calls[0].options.headers.Authorization, 'Bearer fixture-token');
  assert.equal(new URL(calls[2].url).searchParams.get('limit'), '5');
  assert.equal(result.partial, true);
  assert.deepEqual(result.jobs.map(({ title }) => title), ['Other Engineer', 'Senior Engineer']);
  assert.deepEqual(result.jobs[1], {
    id: '10', title: 'Senior Engineer', company: 'Example', companyLogoUrl: 'https://images.jobo.world/logos/example.jpg',
    location: 'Chicago, IL', source: 'greenhouse',
    employmentType: null, experienceLevel: null, workplaceType: null, postedDate: '2026-11-01',
    description: null, salary: null, listingUrl: listing, applicationUrl: apply, linkStatus: 'ats_candidate', verifiedAts: true, savedUrl,
  });
  assert.equal(result.jobs[0].linkStatus, 'listing_only');
  assert.equal(result.jobs[0].verifiedAts, false);
  assert.doesNotMatch(JSON.stringify(result), /fixture-token/);
});

test('any platform with a genuine distinct application URL is pickable, verified or not', async () => {
  const listing = 'https://careers.examplecoxyz.com/jobs/55';
  const apply = 'https://careers.examplecoxyz.com/jobs/55/apply';
  const service = createCareerSiteSearch({
    fetchImpl: async (url) => {
      if (url.includes('/runs')) return Response.json({ data: { id: 'run-c', status: 'SUCCEEDED', defaultDatasetId: 'data-c' } });
      return Response.json([
        { id: 99, title: 'Unverified Platform Role', source: 'successfactors', listing_url: listing, apply_url: apply },
      ]);
    },
    getToken: () => 'fixture-token', getSavedJobs: () => [], pollMs: 0,
  });
  const start = service.start(admin, {});
  const result = await settled(service, start.searchId);
  assert.deepEqual(result.jobs[0], {
    id: '99', title: 'Unverified Platform Role', company: null, companyLogoUrl: null, location: null,
    source: 'successfactors', employmentType: null, experienceLevel: null, workplaceType: null, postedDate: null,
    description: null, salary: null, listingUrl: listing, applicationUrl: apply,
    linkStatus: 'ats_candidate', verifiedAts: false, savedUrl: null,
  });
});

test('the expanded verified-platform list recognizes the newly prioritized ATS vendors and big-name career sites', async () => {
  const urls = [
    ['SuccessFactors', 'https://career5.successfactors.eu/sfcareer/jobreqcareer?jobId=1'],
    ['iCIMS', 'https://careers-amd.icims.com/jobs/1/apply'],
    ['ADP', 'https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=1'],
    ['Oracle Taleo', 'https://phh.tbe.taleo.net/phh01/ats/careers/requisition.jsp?org=X&cws=1&rid=1'],
    ['Oracle Cloud', 'https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/jobs/job/1'],
    ['Amazon', 'https://amazon.jobs/en/jobs/1'],
    ['Microsoft', 'https://careers.microsoft.com/v2/global/en/job/1'],
    ['Google', 'https://careers.google.com/jobs/results/1'],
  ];
  for (const [label, apply] of urls) {
    const service = createCareerSiteSearch({
      fetchImpl: async (url) => {
        if (url.includes('/runs')) return Response.json({ data: { id: 'run-v', status: 'SUCCEEDED', defaultDatasetId: 'data-v' } });
        return Response.json([{ id: 1, title: label, apply_url: apply }]);
      },
      getToken: () => 'fixture-token', getSavedJobs: () => [], pollMs: 0,
    });
    const start = service.start(admin, {});
    const result = await settled(service, start.searchId);
    assert.equal(result.jobs[0].verifiedAts, true, `${label} (${apply}) should be recognized as a verified platform`);
  }
});

test('default (relevance) ordering surfaces verified-platform jobs first, keeping provider order within each group', async () => {
  const service = createCareerSiteSearch({
    fetchImpl: async (url) => {
      if (url.includes('/runs')) return Response.json({ data: { id: 'run-p', status: 'SUCCEEDED', defaultDatasetId: 'data-p' } });
      return Response.json([
        { id: 1, title: 'Unverified A', apply_url: 'https://careers.unverified-one.test/jobs/1' },
        { id: 2, title: 'Verified A', apply_url: 'https://boards.greenhouse.io/x/jobs/1' },
        { id: 3, title: 'Unverified B', apply_url: 'https://careers.unverified-two.test/jobs/1' },
        { id: 4, title: 'Verified B', apply_url: 'https://jobs.ashbyhq.com/x/1' },
      ]);
    },
    getToken: () => 'fixture-token', getSavedJobs: () => [], pollMs: 0,
  });
  const start = service.start(admin, {});
  const result = await settled(service, start.searchId);
  assert.deepEqual(result.jobs.map((job) => job.title), ['Verified A', 'Verified B', 'Unverified A', 'Unverified B']);
});

test('an explicit date/salary sort is not reordered by platform', async () => {
  const service = createCareerSiteSearch({
    fetchImpl: async (url) => {
      if (url.includes('/runs')) return Response.json({ data: { id: 'run-d', status: 'SUCCEEDED', defaultDatasetId: 'data-d' } });
      return Response.json([
        { id: 1, title: 'Unverified, newer', apply_url: 'https://careers.unverified-three.test/jobs/1', date_posted: '2026-11-05' },
        { id: 2, title: 'Verified, older', apply_url: 'https://boards.greenhouse.io/x/jobs/2', date_posted: '2026-11-01' },
      ]);
    },
    getToken: () => 'fixture-token', getSavedJobs: () => [], pollMs: 0,
  });
  const start = service.start(admin, { sortBy: 'date' });
  const result = await settled(service, start.searchId);
  assert.deepEqual(result.jobs.map((job) => job.title), ['Unverified, newer', 'Verified, older']);
});

test('sends multiple comma-separated job titles as separate OR-ed queries', async () => {
  const calls = [];
  const service = createCareerSiteSearch({
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (calls.length === 1) return Response.json({ data: { id: 'run-b', status: 'SUCCEEDED', defaultDatasetId: 'data-b' } });
      return Response.json([]);
    },
    getToken: () => 'fixture-token', getSavedJobs: () => [], pollMs: 0,
  });
  const start = service.start(admin, { keyword: ' Software Engineer , Data Scientist ' });
  await settled(service, start.searchId);
  assert.deepEqual(JSON.parse(calls[0].options.body).queries, ['Software Engineer', 'Data Scientist']);
});

test('returns empty results and sanitizes missing credentials, provider errors, and timeouts', async () => {
  const noToken = createCareerSiteSearch({ getToken: () => '' });
  assert.throws(() => noToken.start(admin), { status: 503 });
  const options = { getToken: () => 'secret', getSavedJobs: () => [], pollMs: 0 };
  const cases = [
    [async () => new Response('raw secret', { status: 429 }), /rate limiting/],
    [async () => { throw new Error('raw secret'); }, /reach the job provider/],
    [async () => Response.json({ data: { id: 'timed', status: 'TIMED-OUT' } }), /timed out/],
  ];
  for (const [fetchImpl, message] of cases) {
    const service = createCareerSiteSearch({ ...options, fetchImpl });
    const result = await settled(service, service.start(admin).searchId);
    assert.equal(result.status, 'failed');
    assert.match(result.error, message);
    assert.doesNotMatch(result.error, /secret/);
  }
  const service = createCareerSiteSearch({ ...options, fetchImpl: async (url) =>
    Response.json(url.includes('/items?') ? [] : { data: { id: 'empty', status: 'SUCCEEDED', defaultDatasetId: 'empty-data' } }) });
  const result = await settled(service, service.start(admin).searchId);
  assert.equal(result.status, 'completed');
  assert.equal(result.resultCount, 0);
  assert.deepEqual(result.jobs, []);
});
