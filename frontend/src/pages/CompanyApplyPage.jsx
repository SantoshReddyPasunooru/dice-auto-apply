import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { jobLabel, readSelectedJobUrls, writeSelectedJobUrls } from '../lib/jobLinks';
import { atsFromUrl, TEACHER_STUDENT_ATS } from '../lib/atsDetect';

const PAGE_SIZE = 10;
const POLL_MS = 1200;

const DEFAULT_FILTERS = {
  keyword: 'Software Engineer',
  location: '',
  country: 'United States',
  maxItems: 20,
  jobType: '',
  experienceLevel: '',
  datePosted: '',
  sortBy: 'relevance',
  remoteOnly: false,
  includeCompanyDetails: true,
  includeSalary: true,
  // Scoped down for now, per request -- only these ATS vendors are fetched from. Clear
  // this field in Advanced filters (or edit this default) to widen it back out again.
  sources: 'workday, greenhouse, ashby, lever',
  // Employer names go in a separate filter from ATS source -- the job search provider's
  // "sources" field only recognizes ATS platform IDs (greenhouse, lever, etc.) and
  // silently matches nothing for a company name like "amazon" or "google".
  companies: 'amazon, google, meta, microsoft',
};

function truncateWords(text, maxWords = 4) {
  if (!text) return text;
  const words = String(text).trim().split(/\s+/);
  if (words.length <= maxWords) return text;
  return `${words.slice(0, maxWords).join(' ')} etc`;
}

function formatLocation(location) {
  if (!location) return '—';
  return location.split(' · ').map((part) => {
    const segments = part.split(', ').map((item) => item.trim()).filter(Boolean);
    if (segments.length > 2 && /^united states$/i.test(segments[segments.length - 1])) segments.pop();
    return segments.join(', ');
  }).join(' · ');
}

function formatPostedAge(postedDate) {
  if (!postedDate) return '—';
  const parsed = Date.parse(postedDate);
  if (Number.isNaN(parsed)) return postedDate;
  const days = Math.floor((Date.now() - parsed) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1d ago';
  return `${days}d ago`;
}

function formatSalary(salary) {
  if (!salary) return '—';
  const { min, max, currency } = salary;
  const prefix = !currency || currency === 'USD' ? '$' : `${currency} `;
  const amount = (value) => (value == null ? null : `${prefix}${Math.round(value).toLocaleString()}`);
  const low = amount(min);
  const high = amount(max);
  const range = low && high && low !== high ? `${low}–${high}` : high || low;
  if (!range) return '—';
  return salary.period ? `${range}/${salary.period}` : range;
}

function CompanyLogo({ url, name }) {
  const [failed, setFailed] = useState(false);
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const style = { width: 22, height: 22, borderRadius: 5, flex: '0 0 auto' };
  if (url && !failed) {
    return (
      <img
        src={url}
        alt={name ? `${name} logo` : 'Company logo'}
        style={{ ...style, objectFit: 'contain', background: '#fff' }}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      style={{
        ...style, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--border)', color: 'var(--muted)', fontSize: 12, fontWeight: 700,
      }}
    >
      {initial}
    </div>
  );
}

export function CompanyApplyPage() {
  const [view, setView] = useState('discover');

  return (
    <>
      <PageHeader title="Company apply" badge={<Badge tone="connected">Ready</Badge>} />
      <p className="muted home-lead">Fetch live career-site jobs or reuse saved ones. You will pick customers later.</p>

      <div className="toolbar-actions" style={{ marginBottom: 12 }}>
        <Button type="button" variant={view === 'discover' ? 'primary' : 'ghost'} onClick={() => setView('discover')}>
          Discover jobs
        </Button>
        <Button type="button" variant={view === 'saved' ? 'primary' : 'ghost'} onClick={() => setView('saved')}>
          Saved jobs
        </Button>
      </div>

      {view === 'discover' ? <DiscoverJobsCard /> : <SavedJobsCard />}
    </>
  );
}

function DiscoverJobsCard() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [status, setStatus] = useState('idle'); // idle | pending | completed | failed
  const [error, setError] = useState('');
  const [jobs, setJobs] = useState([]);
  const [resultCount, setResultCount] = useState(0);
  const [requestedCount, setRequestedCount] = useState(DEFAULT_FILTERS.maxItems);
  const [partial, setPartial] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [saveNote, setSaveNote] = useState('');
  const generation = useRef(0);

  useEffect(() => () => { generation.current += 1; }, []);

  function setFilter(key, value) {
    setFilters((previous) => ({ ...previous, [key]: value }));
  }

  function jobKey(job) {
    return job.applicationUrl || job.listingUrl;
  }

  function isPickable(job) {
    // Any job with a usable URL can be picked -- "listing only" just means the
    // provider only gave one URL for both listing and apply, not that there's
    // no apply form. The generic apply flow opens the job page and looks for
    // an Apply button regardless, so there's nothing platform-specific to gate
    // on here anymore.
    return Boolean(job.listingUrl || job.applicationUrl);
  }

  function buildBody() {
    const sources = filters.sources.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
    const companies = filters.companies.split(',').map((item) => item.trim()).filter(Boolean);
    return {
      keyword: filters.keyword.trim(),
      location: filters.location.trim(),
      country: filters.country.trim(),
      maxItems: Math.min(50, Math.max(1, Math.round(Number(filters.maxItems)) || 20)),
      jobType: filters.jobType,
      experienceLevel: filters.experienceLevel,
      datePosted: filters.datePosted,
      sortBy: filters.sortBy,
      remoteOnly: filters.remoteOnly,
      includeCompanyDetails: filters.includeCompanyDetails,
      includeSalary: filters.includeSalary,
      sources,
      companies,
    };
  }

  async function saveToCatalog(fetchedJobs) {
    const payload = fetchedJobs
      .map((job) => ({ url: job.applicationUrl || job.listingUrl, title: job.title, company: job.company, description: job.description, postedDate: job.postedDate }))
      .filter((job) => job.url);
    if (!payload.length) return;
    setSaveNote('');
    try {
      const result = await api.post('/api/job-links/bulk', { jobs: payload });
      setSaveNote(
        `Saved ${result.saved} job${result.saved === 1 ? '' : 's'} to Saved jobs`
        + (result.already_saved ? ` (${result.already_saved} already there).` : '.'),
      );
    } catch (err) {
      setSaveNote(`Could not save these jobs to Saved jobs: ${err.message}`);
    }
  }

  async function poll(id, gen) {
    for (;;) {
      if (generation.current !== gen) return;
      let result;
      try {
        result = await api.get(`/api/career-site-searches/${id}`);
      } catch (err) {
        if (generation.current !== gen) return;
        setStatus('failed');
        setError(err.message || 'Could not check the job search.');
        return;
      }
      if (generation.current !== gen) return;
      if (result.status === 'pending') {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        continue;
      }
      if (result.status === 'failed') {
        setStatus('failed');
        setError(result.error || 'The job search failed.');
        return;
      }
      setJobs(result.jobs || []);
      setResultCount(result.resultCount ?? (result.jobs || []).length);
      setPartial(Boolean(result.partial));
      setSelected(new Set());
      setStatus('completed');
      void saveToCatalog(result.jobs || []);
      return;
    }
  }

  async function fetchJobs(event) {
    event.preventDefault();
    setError('');
    setSaveNote('');
    setStatus('pending');
    const gen = ++generation.current;
    setRequestedCount(Math.min(50, Math.max(1, Math.round(Number(filters.maxItems)) || 20)));
    try {
      const start = await api.post('/api/career-site-searches', buildBody());
      if (generation.current !== gen) return;
      if (start.requestedCount) setRequestedCount(start.requestedCount);
      await poll(start.searchId, gen);
    } catch (err) {
      if (generation.current !== gen) return;
      setStatus('failed');
      setError(err.message || 'Could not start the job search.');
    }
  }

  function toggleJob(job, checked) {
    if (!isPickable(job)) return;
    setSelected((previous) => {
      const next = new Set(previous);
      const key = jobKey(job);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  const pickableJobs = jobs.filter(isPickable);
  const allPickableSelected = pickableJobs.length > 0 && pickableJobs.every((job) => selected.has(jobKey(job)));

  function toggleAll(checked) {
    setSelected((previous) => {
      const next = new Set(previous);
      pickableJobs.forEach((job) => {
        const key = jobKey(job);
        if (checked) next.add(key);
        else next.delete(key);
      });
      return next;
    });
  }

  return (
    <Card title="Discover jobs">
      <form onSubmit={fetchJobs}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ flex: '2 1 220px' }}>
            <Field label="Job titles (comma-separated, up to 5)">
              <input
                value={filters.keyword}
                onChange={(event) => setFilter('keyword', event.target.value)}
                placeholder="Software engineer, Data scientist"
              />
            </Field>
          </div>
          <div style={{ flex: '1 1 140px' }}>
            <Field label="Location">
              <input value={filters.location} onChange={(event) => setFilter('location', event.target.value)} placeholder="Chicago, IL" />
            </Field>
          </div>
          <div style={{ flex: '1 1 140px' }}>
            <Field label="Date posted">
              <select value={filters.datePosted} onChange={(event) => setFilter('datePosted', event.target.value)}>
                <option value="">Any time</option>
                <option value="24h">Last 24 hours</option>
                <option value="3d">Last 3 days</option>
                <option value="7d">Last 7 days</option>
                <option value="14d">Last 14 days</option>
                <option value="30d">Last 30 days</option>
              </select>
            </Field>
          </div>
        </div>

        <details className="gmail-account-controls">
          <summary>Advanced filters</summary>
          <div className="form-grid" style={{ marginTop: 10 }}>
            <Field label="Country">
              <input value={filters.country} onChange={(event) => setFilter('country', event.target.value)} placeholder="United States" />
            </Field>
            <Field label="Result limit (1-50)">
              <input
                type="number" min="1" max="50" value={filters.maxItems}
                onChange={(event) => setFilter('maxItems', event.target.value)}
              />
            </Field>
            <Field label="Employment type">
              <select value={filters.jobType} onChange={(event) => setFilter('jobType', event.target.value)}>
                <option value="">Any type</option>
                <option value="full-time">Full-time</option>
                <option value="part-time">Part-time</option>
                <option value="contract">Contract</option>
                <option value="internship">Internship</option>
                <option value="freelance">Freelance</option>
                <option value="temporary">Temporary</option>
              </select>
            </Field>
            <Field label="Experience level">
              <select value={filters.experienceLevel} onChange={(event) => setFilter('experienceLevel', event.target.value)}>
                <option value="">Any level</option>
                <option value="intern">Intern</option>
                <option value="entry">Entry</option>
                <option value="mid">Mid</option>
                <option value="senior">Senior</option>
                <option value="lead">Lead</option>
                <option value="executive">Executive</option>
              </select>
            </Field>
            <Field label="Sort by">
              <select value={filters.sortBy} onChange={(event) => setFilter('sortBy', event.target.value)}>
                <option value="relevance">Relevance</option>
                <option value="date">Date</option>
                <option value="salary">Salary</option>
              </select>
            </Field>
            <Field label="ATS source (comma-separated, optional)">
              <input value={filters.sources} onChange={(event) => setFilter('sources', event.target.value)} placeholder="greenhouse, lever" />
              {/* Confirmed live: the provider's own filters combine as AND within one
                  request, so "greenhouse, lever" sources plus "amazon, google" companies
                  used to come back almost empty -- those mega-employers essentially never
                  post through these platforms, so asking for their intersection in one call
                  found nothing. The backend now runs this filter and Company below as two
                  separate searches and merges them (OR, not AND) whenever both are set, so
                  either matching either platform or either company is enough. */}
              <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                Matches jobs on any of these platforms, OR any company listed below -- not both at once. Set this alone, Company alone, or both together to widen results.
              </p>
            </Field>
            <Field label="Company (comma-separated, optional)">
              <input value={filters.companies} onChange={(event) => setFilter('companies', event.target.value)} placeholder="airbnb, stripe, notion" />
            </Field>
          </div>
          <div className="level-filter">
            <label className="check">
              <input type="checkbox" checked={filters.remoteOnly} onChange={(event) => setFilter('remoteOnly', event.target.checked)} />
              Remote only
            </label>
            <label className="check">
              <input type="checkbox" checked={filters.includeCompanyDetails} onChange={(event) => setFilter('includeCompanyDetails', event.target.checked)} />
              Include company details
            </label>
            <label className="check">
              <input type="checkbox" checked={filters.includeSalary} onChange={(event) => setFilter('includeSalary', event.target.checked)} />
              Include salary
            </label>
          </div>
        </details>

        <div className="toolbar-actions" style={{ marginTop: 12 }}>
          <Button type="submit" disabled={status === 'pending'}>
            {status === 'pending' ? 'Fetching jobs…' : 'Fetch jobs'}
          </Button>
          {status === 'completed' ? (
            <span className="muted">
              {resultCount} job{resultCount === 1 ? '' : 's'} found
              {partial ? ` (requested ${requestedCount})` : ''}
            </span>
          ) : null}
        </div>
        {saveNote ? <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>{saveNote}</p> : null}
      </form>

      <div aria-live="polite" role="status">
        {status === 'failed' && error ? (
          <p role="alert" className="muted" style={{ color: 'var(--danger, #f87171)', marginTop: 12 }}>
            {error}{jobs.length ? ' Showing the last successful results below.' : ''}
          </p>
        ) : null}
      </div>

      {jobs.length ? (
        <>
          <div className="toolbar-actions" style={{ margin: '16px 0 8px', justifyContent: 'space-between' }}>
            <span className="muted">{selected.size} selected</span>
            {selected.size ? (
              <Link className="btn" to={`/companies/customers?${[...selected].map((url) => `url=${encodeURIComponent(url)}`).join('&')}`}>
                Pick customers for {selected.size} job{selected.size === 1 ? '' : 's'}
              </Link>
            ) : (
              <Button type="button" disabled>
                Pick customers for 0 jobs
              </Button>
            )}
          </div>
          <div className="table-wrap">
            <table className="customer-table job-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      checked={allPickableSelected}
                      disabled={pickableJobs.length === 0}
                      onChange={(event) => toggleAll(event.target.checked)}
                      title="Select all eligible"
                    />
                  </th>
                  <th>Role</th>
                  <th>Location</th>
                  <th>Posted</th>
                  <th>Type</th>
                  <th>Salary</th>
                  <th>Source</th>
                  <th>Link</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => {
                  const key = jobKey(job);
                  const pickable = isPickable(job);
                  const isSelected = selected.has(key);
                  const sourceLabel = job.source || atsFromUrl(job.listingUrl || job.applicationUrl || '');
                  return (
                    <tr
                      key={key}
                      className={isSelected ? 'is-selected' : ''}
                      onClick={() => pickable && toggleJob(job, !isSelected)}
                      style={{ cursor: pickable ? 'pointer' : 'default' }}
                    >
                      <td>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={!pickable}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => toggleJob(job, event.target.checked)}
                        />
                      </td>
                      <td style={{ maxWidth: 360 }}>
                        <div className="job-role">
                          <CompanyLogo url={job.companyLogoUrl} name={job.company} />
                          <span>
                            <strong>{truncateWords(job.title)}</strong>
                            {job.company ? <span className="muted"> · {truncateWords(job.company)}</span> : null}
                          </span>
                        </div>
                      </td>
                      <td className="muted">{truncateWords(formatLocation(job.location))}</td>
                      <td className="muted">{formatPostedAge(job.postedDate)}</td>
                      <td className="muted">{truncateWords(job.employmentType) || '—'}</td>
                      <td className="muted">{formatSalary(job.salary)}</td>
                      <td>
                        <Badge
                          tone={pickable && job.verifiedAts ? 'connected' : pickable ? 'paused' : 'stopped'}
                          title={pickable && !job.verifiedAts ? 'Not yet manually verified — may need an account or login step. Watch for a paused run.' : undefined}
                        >
                          {truncateWords(sourceLabel) || 'unknown'}
                        </Badge>
                      </td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <a href={job.listingUrl || job.applicationUrl} target="_blank" rel="noreferrer">View</a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : status === 'completed' ? (
        <p className="muted">No jobs matched those filters.</p>
      ) : status === 'idle' ? (
        <p className="muted">Set filters and click Fetch jobs to pull live career-site listings.</p>
      ) : null}
    </Card>
  );
}

function SavedJobsCard() {
  const [jobs, setJobs] = useState([]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selectedUrls, setSelectedUrls] = useState(() => new Set(readSelectedJobUrls()));
  const [message, setMessage] = useState('');

  async function loadJobs() {
    const rows = await api.get('/api/job-links');
    setJobs(Array.isArray(rows) ? rows : []);
    return Array.isArray(rows) ? rows : [];
  }

  useEffect(() => {
    loadJobs().catch((err) => setMessage(err.message));
  }, []);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return jobs;
    return jobs.filter((job) => {
      const hay = `${job.title || ''} ${job.company || ''} ${job.url || ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [jobs, query]);

  useEffect(() => {
    setPage(1);
  }, [query]);

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [visible, currentPage],
  );

  function toggleJob(jobUrl, checked) {
    setSelectedUrls((previous) => {
      const next = new Set(previous);
      if (checked) next.add(jobUrl);
      else next.delete(jobUrl);
      writeSelectedJobUrls([...next]);
      return next;
    });
  }

  async function clearJobs() {
    if (!jobs.length) return;
    const confirmed = window.confirm(`Remove all ${jobs.length} saved job${jobs.length === 1 ? '' : 's'}? This cannot be undone.`);
    if (!confirmed) return;
    setMessage('');
    try {
      await api.delete('/api/job-links');
      await loadJobs();
      setSelectedUrls(new Set());
      writeSelectedJobUrls([]);
      setMessage('Saved jobs cleared.');
    } catch (err) {
      setMessage(err.message);
    }
  }

  const selectedJobs = jobs.filter((job) => selectedUrls.has(job.url));

  return (
    <Card title="Saved jobs">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <Field label="Search">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Job title, company, or link" />
        </Field>
        <div className="toolbar-actions">
          <span className="muted">
            {visible.length} job{visible.length === 1 ? '' : 's'}
            {query && visible.length !== jobs.length ? ` of ${jobs.length}` : ''}
          </span>
          {jobs.length ? <Button type="button" variant="danger" onClick={clearJobs}>Clear all</Button> : null}
        </div>
      </div>

      {selectedJobs.length ? (
        <p style={{ margin: '12px 0' }}>
          <Link
            className="btn"
            to={`/companies/customers?${selectedJobs.map((job) => `url=${encodeURIComponent(job.url)}`).join('&')}`}
          >
            {selectedJobs.length === 1
              ? `Pick customers for ${jobLabel(selectedJobs[0])}`
              : `Pick customers for ${selectedJobs.length} jobs`}
          </Link>
        </p>
      ) : null}

      {message ? <p className="muted">{message}</p> : null}

      {visible.length ? (
        <div className="table-wrap">
          <table className="customer-table job-table">
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    checked={pageRows.length > 0 && pageRows.every((job) => selectedUrls.has(job.url))}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelectedUrls((previous) => {
                        const next = new Set(previous);
                        pageRows.forEach((job) => (checked ? next.add(job.url) : next.delete(job.url)));
                        writeSelectedJobUrls([...next]);
                        return next;
                      });
                    }}
                    title="Select all on this page"
                  />
                </th>
                <th>Job</th>
                <th>ATS</th>
                <th>Link</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((job) => {
                const ats = atsFromUrl(job.url);
                const isSelected = selectedUrls.has(job.url);
                return (
                  <tr
                    key={job.url}
                    className={isSelected ? 'is-selected' : ''}
                    onClick={() => toggleJob(job.url, !isSelected)}
                  >
                    <td>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => toggleJob(job.url, event.target.checked)}
                      />
                    </td>
                    <td><strong>{jobLabel(job)}</strong></td>
                    <td>
                      <Badge tone={TEACHER_STUDENT_ATS.has(ats) ? 'warning' : 'connected'}>
                        {ats}
                      </Badge>
                    </td>
                    <td className="muted">{job.url}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">
          {query ? 'No saved jobs match that search.' : 'No saved jobs yet. Use Discover jobs to find live listings.'}
        </p>
      )}

      {totalPages > 1 ? (
        <div className="pagination" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
          <Button type="button" variant="ghost" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Prev</Button>
          {Array.from({ length: totalPages }, (_, index) => index + 1).map((number) => (
            <Button
              key={number}
              type="button"
              variant={number === currentPage ? 'primary' : 'ghost'}
              onClick={() => setPage(number)}
            >
              {number}
            </Button>
          ))}
          <Button type="button" variant="ghost" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</Button>
        </div>
      ) : null}
    </Card>
  );
}
