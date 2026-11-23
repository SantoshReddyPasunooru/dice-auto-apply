import { setTimeout as delay } from 'node:timers/promises';
import '../src/config/index.js';

const maxResults = 20;
const input = {
  queries: ['Software Engineer'],
  search_description: false,
  locations: ['United States'],
  sources: ['greenhouse', 'lever', 'ashby', 'workday'],
  page_size: maxResults,
  include_company_details: true,
};

function urlHost(value) {
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
      return url.hostname.toLowerCase();
    }
  } catch { /* skip malformed fields */ }
  return '';
}

function summarize(items) {
  const counts = { directApplication: 0, listingOnly: 0, unusable: 0 };
  const sample = items.map((item) => {
    const fields = item && typeof item === 'object' && !Array.isArray(item) ? item : {};
    const applyHost = urlHost(fields.apply_url);
    const listingHost = urlHost(fields.listing_url);
    if (applyHost && fields.apply_url !== fields.listing_url) counts.directApplication++;
    else if (listingHost || applyHost) counts.listingOnly++;
    else counts.unusable++;
    return { source: fields.source, applyHost, listingHost, fields: Object.keys(fields).sort() };
  });
  return { resultCount: items.length, counts, sample };
}

async function main() {
  const token = process.env.APIFY_TOKEN?.trim();
  if (!token) throw new Error('APIFY_TOKEN is missing. Configure it in the local backend .env or shell.');
  const startTime = Date.now();
  const deadline = startTime + 180_000;
  async function api(path, options = {}) {
    const response = await fetch(`https://api.apify.com/v2/${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(Math.max(1, Math.min(30_000, deadline - Date.now()))),
    }).catch(() => { throw new Error('Apify request failed or timed out.'); });
    if (!response.ok) throw new Error(`Apify returned HTTP ${response.status}.`);
    return response.json();
  }
  const started = await api('actors/NDli5o5pYKW1atJAY/runs?timeout=120', {
    method: 'POST', body: JSON.stringify(input),
  });
  let run = started.data;
  if (!run?.id) throw new Error('Apify did not return a run ID.');
  while (['READY', 'RUNNING', 'TIMING-OUT', 'ABORTING'].includes(run.status) && Date.now() < deadline) {
    await delay(3000);
    ({ data: run } = await api(`actor-runs/${encodeURIComponent(run.id)}`));
  }
  if (run.status !== 'SUCCEEDED' || !run.defaultDatasetId) {
    throw new Error(`Actor did not complete successfully (status: ${run.status}).`);
  }
  const items = await api(`datasets/${encodeURIComponent(run.defaultDatasetId)}/items?limit=${maxResults}&clean=true`);
  if (!Array.isArray(items)) throw new Error('Apify returned an unexpected dataset response.');
  console.log(JSON.stringify({ status: run.status, elapsedSeconds: (Date.now() - startTime) / 1000, ...summarize(items) }, null, 2));
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
