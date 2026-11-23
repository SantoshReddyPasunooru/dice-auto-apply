import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { atsFromUrl, TEACHER_STUDENT_ATS } from '../lib/atsDetect';

/**
 * Two-step progress bar: "fetch" → "extract" → done.
 * step: null | 'fetch' | 'extract' | 'done'
 */
function FetchProgress({ step, elapsed }) {
  if (!step || step === 'done') return null;

  const steps = [
    { id: 'fetch',   label: 'Opening job page in headless browser' },
    { id: 'extract', label: 'AI extracting job description' },
  ];

  const barStyle = {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    margin: '0.75rem 0 0',
    padding: '0.75rem 1rem',
    background: 'transparent',
    borderRadius: '6px',
    border: '1px solid var(--color-border, rgba(255,255,255,0.12))',
  };
  const rowStyle = (active, done) => ({
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    opacity: done ? 0.5 : active ? 1 : 0.4,
    fontSize: '0.875em',
  });
  const dotStyle = (active, done) => ({
    width: 10, height: 10, borderRadius: '50%', flexShrink: 0, flexShrink: 0,
    background: done
      ? 'var(--color-success, #27ae60)'
      : active
        ? 'var(--color-primary, #6366f1)'
        : 'currentColor',
    opacity: active || done ? 1 : 0.3,
  });

  const currentIdx = steps.findIndex((s) => s.id === step);

  return (
    <div style={barStyle}>
      {steps.map((s, i) => {
        const active = s.id === step;
        const done   = i < currentIdx;
        return (
          <div key={s.id} style={rowStyle(active, done)}>
            <span style={dotStyle(active, done)} />
            {active ? <span className="spinner-inline" style={{ width: 12, height: 12 }} /> : null}
            <span>{s.label}{active ? `… (${elapsed}s)` : ''}</span>
            {done ? <span style={{ marginLeft: 'auto', color: 'var(--color-success, #27ae60)' }}>✓</span> : null}
          </div>
        );
      })}
    </div>
  );
}

/** Collapsible wrapper around the fetched JD result. */
function JdResult({ result }) {
  const [open, setOpen] = useState(false);
  const text = result.jd_text || result.full_text || '';

  return (
    <div style={{ marginTop: '1rem' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          padding: 0,
          color: 'inherit',
          width: '100%',
          textAlign: 'left',
        }}
      >
        <span style={{ fontSize: '0.75em', opacity: 0.5, fontFamily: 'monospace' }}>
          {open ? '▾' : '▸'}
        </span>
        <strong style={{ fontSize: '0.95em' }}>{result.title || '(no title)'}</strong>
        <a
          href={result.url}
          target="_blank"
          rel="noopener noreferrer"
          style={{ fontSize: '0.8em', opacity: 0.55, marginLeft: '0.25rem' }}
          onClick={(e) => e.stopPropagation()}
        >
          {result.url}
        </a>
      </button>

      {open ? <JdSections text={text} /> : null}
    </div>
  );
}

/** Renders LLM-extracted JD text (markdown-style ## / ### sections) as styled blocks. */
function JdSections({ text }) {
  if (!text) return null;

  // Match ## or ### headings (LLM sometimes uses either)
  const HEADING_RE = /^#{2,4}\s+(.+)/;

  const sections = [];
  let current = null;
  for (const raw of text.split('\n')) {
    const m = raw.match(HEADING_RE);
    if (m) {
      if (current) sections.push(current);
      current = { heading: m[1].trim(), lines: [] };
    } else if (current) {
      current.lines.push(raw);
    } else {
      if (!sections.length || sections[sections.length - 1].heading) {
        sections.push({ heading: null, lines: [] });
      }
      sections[sections.length - 1].lines.push(raw);
    }
  }
  if (current) sections.push(current);

  const hasHeadings = sections.some((s) => s.heading);

  // No headings — render as plain preformatted text (no white box)
  if (!hasHeadings) {
    return (
      <pre style={{
        margin: '0.5rem 0 0',
        padding: 0,
        fontFamily: 'monospace',
        fontSize: '0.85em',
        lineHeight: 1.6,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        background: 'transparent',
        color: 'inherit',
        border: 'none',
      }}>
        {text.trim()}
      </pre>
    );
  }

  const sectionStyle = { marginBottom: '1.1rem' };
  const headingStyle = {
    margin: '0 0 0.3rem',
    fontSize: '0.78em',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    opacity: 0.55,
  };
  const bodyStyle = {
    margin: 0,
    fontSize: '0.88em',
    lineHeight: 1.65,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  };

  return (
    <div style={{ marginTop: '0.75rem' }}>
      {sections
        .filter((s) => s.heading || s.lines.some((l) => l.trim()))
        .map((s, i) => (
          <div key={i} style={sectionStyle}>
            {s.heading ? <p style={headingStyle}>{s.heading}</p> : null}
            <p style={bodyStyle}>{s.lines.join('\n').trim()}</p>
          </div>
        ))}
    </div>
  );
}

const ACTIVE_STATUSES = new Set(['recording', 'running']);
const POLL_INTERVAL = 3000;

function statusLabel(status) {
  if (status === 'recording') return 'Recording — fill the form in the headed browser…';
  if (status === 'running') return 'Running — replaying the playbook…';
  if (status === 'applied') return 'Applied successfully.';
  if (status === 'paused') return 'Paused — edit the playbook and click Resume.';
  if (status === 'failed') return 'Failed.';
  return status || '';
}

const MATCH_COLOR = {
  strong:  'var(--color-success,  #27ae60)',
  partial: 'var(--color-warning,  #f39c12)',
  weak:    'var(--color-error,    #e74c3c)',
  no:      'var(--color-error,    #e74c3c)',
};

/** Shows ATS score / optimize status for one customer row. */
function AtsCell({ person }) {
  const opt = person.optimize || {};
  if (!person.eligible || person.gate_rejected) {
    return <span className="muted" style={{ fontSize: 12 }}>—</span>;
  }
  if (!opt.status || opt.status === 'profile_incomplete') {
    return <span className="muted" style={{ fontSize: 12 }}>—</span>;
  }
  if (opt.status === 'no_resume') {
    return <span className="muted" style={{ fontSize: 12 }}>No resume</span>;
  }
  if (opt.status === 'rejected') {
    return (
      <div>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-error, #e74c3c)' }}>
          Rejected
        </span>
        {opt.rejection_reason ? (
          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{opt.rejection_reason}</div>
        ) : null}
      </div>
    );
  }
  if (opt.status === 'optimized') {
    const before = opt.ats_before != null ? `${opt.ats_before}%` : null;
    const after  = opt.ats_after  != null ? `${opt.ats_after}%`  : null;
    const label  = before && after ? `${before} → ${after}` : after || 'Done';
    return (
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-success, #27ae60)' }}>
        {label}
      </span>
    );
  }
  // ready
  return <span className="muted" style={{ fontSize: 12 }}>Ready</span>;
}

/**
 * Customer-picker card.
 * - Loads all profiles immediately on mount (no URL needed).
 * - When jobUrl is set, runs the same job-picks eligibility check as CompanyApplyCustomersPage.
 * - When jdText is set, offers "Match with JD" to score each customer via Ollama.
 */
function CustomersCard({ jobUrl, jdText }) {
  const [customers, setCustomers]   = useState([]);
  const [matchMap, setMatchMap]     = useState({});  // email → { match, score, reason, missing }
  const [query, setQuery]           = useState('');
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [checkingElig, setCheckingElig]       = useState(false);
  const [matching, setMatching]       = useState(false);
  const [optimizing, setOptimizing]         = useState(false);
  const [optimizeSummary, setOptimizeSummary] = useState(null);
  const [tailoring, setTailoring]           = useState(false);
  const [tailorSummary, setTailorSummary]   = useState(null);
  const [saving, setSaving]           = useState(false);
  const [message, setMessage]         = useState('');
  const selectAllRef = useRef(null);

  // ── 1. Load all profiles immediately ───────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setLoadingProfiles(true);
    api.get('/api/profiles').then((rows) => {
      if (!cancelled) {
        setCustomers(
          (Array.isArray(rows) ? rows : []).map((p) => ({
            ...p,
            picked:  false,
            eligible: true,   // assume eligible until job-picks says otherwise
          }))
        );
      }
    }).catch(() => {}).finally(() => { if (!cancelled) setLoadingProfiles(false); });
    return () => { cancelled = true; };
  }, []);

  // ── 2. When jobUrl changes, run eligibility via job-picks ───────────────────
  useEffect(() => {
    if (!jobUrl) return;
    let cancelled = false;
    setCheckingElig(true);
    setMessage('');

    (async () => {
      try {
        // Quick load — may already have eligibility data cached
        const data = await api.get(`/api/job-picks?url=${encodeURIComponent(jobUrl)}`);
        if (cancelled) return;
        if (data?.customers?.length) setCustomers(data.customers);

        // If job hasn't been read yet, read it now (same as CompanyApplyCustomersPage)
        if (data?.needs_check) {
          const checked = await api.post('/api/job-picks/read', { url: jobUrl });
          if (!cancelled && checked?.customers?.length) setCustomers(checked.customers);
        }
      } catch {
        // job-picks read failed — keep plain profiles, eligibility stays as-is
      } finally {
        if (!cancelled) setCheckingElig(false);
      }
    })();

    return () => { cancelled = true; };
  }, [jobUrl]);

  // ── 3. Match against JD via Ollama ─────────────────────────────────────────
  async function handleMatch() {
    if (!jdText) return;
    setMatching(true);
    setMessage('');
    try {
      const { matches } = await api.post('/api/companies/workflow/match-customers', { jd_text: jdText });
      const map = {};
      for (const m of (matches || [])) map[m.email] = m;
      setMatchMap(map);

      // Auto-pick strong matches that are also eligible
      const strongEmails = (matches || [])
        .filter((m) => m.match === 'strong')
        .map((m) => m.email);
      if (strongEmails.length && jobUrl) {
        const current = new Set(customers.filter((r) => r.picked).map((r) => r.email));
        strongEmails.forEach((e) => current.add(e));
        await persist([...current]);
      }
    } catch (err) {
      setMessage(err.message || 'Matching failed.');
    } finally {
      setMatching(false);
    }
  }

  // ── Optimize resumes + ATS scoring (same as CompanyApplyCustomersPage) ─────
  async function handleOptimizeAll() {
    if (!jobUrl) return;
    setOptimizing(true);
    setOptimizeSummary(null);
    setMessage('');
    try {
      const result = await api.post('/api/job-picks/optimize-all', { url: jobUrl });
      if (result?.customers?.length) setCustomers(result.customers);
      if (result?.optimize_results) {
        const optimized = result.optimize_results.filter((r) => r.status === 'optimized').length;
        const rejected  = result.optimize_results.filter((r) => r.status === 'rejected').length;
        const errored   = result.optimize_results.filter((r) => r.status === 'error').length;
        setOptimizeSummary({ optimized, rejected, errored });
      }
    } catch (err) {
      setMessage(err.message || 'Optimization failed.');
    } finally {
      setOptimizing(false);
    }
  }

  // ── Resume tailoring: save JD then rewrite + score all eligible resumes ──
  async function handleOptimizeResumes() {
    if (!jobUrl || !jdText) return;
    setTailoring(true);
    setTailorSummary(null);
    setMessage('');
    try {
      const result = await api.post('/api/companies/workflow/optimize-resumes', {
        job_url:   jobUrl,
        jd_text:   jdText,
        job_title: '',
      });
      if (result?.customers?.length) setCustomers(result.customers);
      if (result?.optimize_results) {
        const optimized = result.optimize_results.filter((r) => r.status === 'optimized').length;
        const rejected  = result.optimize_results.filter((r) => r.status === 'rejected').length;
        const errored   = result.optimize_results.filter((r) => r.status === 'error').length;
        setTailorSummary({ optimized, rejected, errored });
      }
    } catch (err) {
      setMessage(err.message || 'Resume optimization failed.');
    } finally {
      setTailoring(false);
    }
  }

  // ── Derived lists ───────────────────────────────────────────────────────────
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? customers.filter((p) => `${p.name || ''} ${p.email || ''}`.toLowerCase().includes(q))
      : customers;

    if (!Object.keys(matchMap).length) return list;
    const order = { strong: 0, partial: 1, weak: 2, no: 3 };
    return [...list].sort((a, b) => {
      const oa = order[matchMap[a.email]?.match] ?? 9;
      const ob = order[matchMap[b.email]?.match] ?? 9;
      return oa - ob;
    });
  }, [customers, query, matchMap]);

  const pickable        = visible.filter((p) => p.eligible && p.optimize?.status !== 'rejected');
  const pickedPickable  = pickable.filter((p) => p.picked);
  const allSelected     = pickable.length > 0 && pickedPickable.length === pickable.length;
  const someSelected    = pickedPickable.length > 0 && !allSelected;

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected;
  }, [someSelected]);

  // ── Persistence ─────────────────────────────────────────────────────────────
  async function persist(updatedEmails) {
    if (!jobUrl) return;
    setSaving(true);
    try {
      const data = await api.put('/api/job-picks', { url: jobUrl, emails: updatedEmails });
      if (data?.customers?.length) setCustomers(data.customers);
    } catch (err) {
      setMessage(err.message || 'Could not save picks.');
    } finally {
      setSaving(false);
    }
  }

  function currentPicked() {
    return new Set(customers.filter((r) => r.picked).map((r) => r.email));
  }
  async function togglePick(person, checked) {
    const set = currentPicked();
    if (checked) set.add(person.email); else set.delete(person.email);
    await persist([...set]);
  }
  async function toggleAll(checked) {
    const set = currentPicked();
    pickable.forEach((p) => { if (checked) set.add(p.email); else set.delete(p.email); });
    await persist([...set]);
  }

  const pickedCount        = customers.filter((r) => r.picked).length;
  const hasMatches         = Object.keys(matchMap).length > 0;
  const strongCount        = Object.values(matchMap).filter((m) => m.match === 'strong').length;
  const readyOptimizeCount = customers.filter(
    (c) => c.eligible && !c.gate_rejected && c.optimize?.status === 'ready',
  ).length;
  // Eligible = can have their resume rewritten (has a resume, not already optimized/rejected)
  const eligibleForTailor = customers.filter(
    (c) => c.eligible && !c.gate_rejected &&
      (!c.optimize?.status || c.optimize?.status === 'ready'),
  ).length;

  return (
    <Card title="Pick customers">
      {message ? <p className="muted">{message}</p> : null}

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
        <p className="muted" style={{ margin: 0 }}>
          {loadingProfiles ? 'Loading…' : `${customers.length} customer${customers.length === 1 ? '' : 's'}`}
          {pickedCount ? ` · ${pickedCount} picked` : ''}
          {checkingElig ? <><span className="spinner-inline" style={{ marginLeft: 6 }} /> checking eligibility…</> : null}
          {hasMatches ? ` · ${strongCount} strong match` : ''}
        </p>

        {readyOptimizeCount > 0 && jobUrl ? (
          <Button type="button" variant="ghost" disabled={optimizing} onClick={handleOptimizeAll}>
            {optimizing
              ? <><span className="spinner-inline" /> Scoring resumes…</>
              : `Check ATS score (${readyOptimizeCount})`}
          </Button>
        ) : null}

        {jdText && eligibleForTailor > 0 && jobUrl ? (
          <Button type="button" disabled={tailoring || optimizing} onClick={handleOptimizeResumes}>
            {tailoring
              ? <><span className="spinner-inline" /> Optimizing resumes…</>
              : `Optimize resumes (${eligibleForTailor})`}
          </Button>
        ) : null}

        {jdText ? (
          <Button type="button" variant="ghost" disabled={matching || loadingProfiles} onClick={handleMatch}>
            {matching ? <><span className="spinner-inline" /> Matching with AI…</> : 'Match with JD'}
          </Button>
        ) : null}
      </div>

      {tailorSummary ? (
        <p className="muted" style={{ fontSize: 13, marginBottom: '0.5rem' }}>
          Resume optimization done.
          {tailorSummary.optimized > 0 && ` ${tailorSummary.optimized} resume${tailorSummary.optimized === 1 ? '' : 's'} rewritten and scored.`}
          {tailorSummary.rejected  > 0 && ` ${tailorSummary.rejected} rejected (ATS score too low).`}
          {tailorSummary.errored   > 0 && ` ${tailorSummary.errored} failed — upload a resume for those customers.`}
        </p>
      ) : null}

      {optimizeSummary ? (
        <p className="muted" style={{ fontSize: 13, marginBottom: '0.5rem' }}>
          ATS check done.
          {optimizeSummary.optimized > 0 && ` ${optimizeSummary.optimized} scored.`}
          {optimizeSummary.rejected  > 0 && ` ${optimizeSummary.rejected} rejected (below threshold).`}
          {optimizeSummary.errored   > 0 && ` ${optimizeSummary.errored} failed.`}
        </p>
      ) : null}

      <Field label="Search">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or email" />
      </Field>

      {!loadingProfiles && visible.length ? (
        <div className="table-wrap">
          <table className="customer-table">
            <thead>
              <tr>
                <th>
                  {pickable.length > 0 && (
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) => toggleAll(e.target.checked)}
                      disabled={saving || !jobUrl}
                      title="Select all eligible"
                    />
                  )}
                </th>
                <th>Name</th>
                <th>Email</th>
                <th>Eligibility</th>
                <th>ATS Score</th>
                {hasMatches ? <th>JD Match</th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((person) => {
                const m = matchMap[person.email];
                const canPick = person.eligible && person.optimize?.status !== 'rejected';
                return (
                  <tr key={person.email}>
                    <td>
                      {canPick ? (
                        <input
                          type="checkbox"
                          checked={Boolean(person.picked)}
                          onChange={(e) => togglePick(person, e.target.checked)}
                          disabled={saving || !jobUrl}
                          title={!jobUrl ? 'Enter a job URL first' : undefined}
                        />
                      ) : null}
                    </td>
                    <td>
                      <strong>
                        {person.name ||
                          [person.first_name, person.last_name].filter(Boolean).join(' ') ||
                          '—'}
                      </strong>
                      {m?.reason ? (
                        <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{m.reason}</div>
                      ) : null}
                      {m?.missing?.length ? (
                        <div className="muted" style={{ fontSize: 11 }}>
                          Missing: {m.missing.slice(0, 3).join(', ')}
                        </div>
                      ) : null}
                    </td>
                    <td className="muted">{person.email}</td>
                    <td>
                      {person.gate_rejected ? (
                        <>
                          <span style={{ fontSize: 12, color: 'var(--color-error, #e74c3c)' }}>Ineligible</span>
                          {person.gate_reason ? (
                            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{person.gate_reason}</div>
                          ) : null}
                        </>
                      ) : person.eligible ? (
                        <span style={{ fontSize: 12, color: 'var(--color-success, #27ae60)' }}>Eligible</span>
                      ) : (
                        <span className="muted" style={{ fontSize: 12 }}>Incomplete profile</span>
                      )}
                    </td>
                    <td><AtsCell person={person} /></td>
                    {hasMatches ? (
                      <td>
                        {m ? (
                          <span style={{ fontSize: 12, fontWeight: 600, color: MATCH_COLOR[m.match] || 'inherit' }}>
                            {m.match} ({m.score})
                          </span>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>—</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : !loadingProfiles ? (
        <p className="muted">No customers found.</p>
      ) : null}
    </Card>
  );
}

export function CompanyWorkflowPage() {
  const [searchParams] = useSearchParams();

  // ── Phase 1: Fetch JD (two-step) ─────────────────────────────────────────
  const [jdUrl, setJdUrl] = useState(() => searchParams.get('url') || '');
  const [jdStep, setJdStep]       = useState(null);   // null|'fetch'|'extract'|'done'
  const [jdElapsed, setJdElapsed] = useState(0);
  const [jdResult, setJdResult]   = useState(null);
  const [jdError, setJdError]     = useState('');
  const jdTimerRef = useRef(null);

  function startElapsed() {
    setJdElapsed(0);
    clearInterval(jdTimerRef.current);
    jdTimerRef.current = setInterval(() => setJdElapsed((n) => n + 1), 1000);
  }
  function stopElapsed() {
    clearInterval(jdTimerRef.current);
  }

  async function handleFetchJd(event) {
    event.preventDefault();
    setJdError('');
    setJdResult(null);
    if (!jdUrl.trim()) { setJdError('Job URL is required.'); return; }

    try {
      // ── Step 1: open page + scrape ──────────────────────────────────────
      setJdStep('fetch');
      startElapsed();
      const pageData = await api.post('/api/companies/workflow/fetch-page', { job_url: jdUrl.trim() });
      if (pageData.status === 'error') throw new Error(pageData.error || 'Page fetch failed.');

      // ── Step 2: Ollama extraction ───────────────────────────────────────
      setJdStep('extract');
      startElapsed();
      const jdData = await api.post('/api/companies/workflow/extract-jd', {
        full_text: pageData.full_text,
        url:       pageData.url,
        title:     pageData.title,
      });

      setJdStep('done');
      setJdResult(jdData);
    } catch (err) {
      setJdError(err.message || 'Failed to fetch JD.');
      setJdStep(null);
    } finally {
      stopElapsed();
    }
  }

  // ── Phase 2: Record & Replay ─────────────────────────────────────────────
  const [company, setCompany] = useState(() => searchParams.get('company') || '');
  const [jobUrl, setJobUrl] = useState(() => searchParams.get('url') || '');
  const [jobTitle, setJobTitle] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [profiles, setProfiles] = useState([]);
  const [threadId, setThreadId] = useState('');
  const [thread, setThread] = useState(null);
  const [editPlaybook, setEditPlaybook] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const pollTimer = useRef(null);

  useEffect(() => {
    api.get('/api/profiles').then((rows) => {
      setProfiles(Array.isArray(rows) ? rows : []);
    }).catch(() => {});
  }, []);

  const loadThread = useCallback(async (tid) => {
    if (!tid) return null;
    try {
      const found = await api.get(`/api/workflow/thread/${encodeURIComponent(tid)}`);
      setThread(found || null);
      return found || null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!threadId) return;
    let cancelled = false;

    async function poll() {
      if (cancelled) return;
      try {
        const found = await loadThread(threadId);
        if (cancelled) return;
        if (found && ACTIVE_STATUSES.has(found.status)) {
          pollTimer.current = setTimeout(poll, POLL_INTERVAL);
        }
      } catch {
        // silently ignore poll errors
      }
    }

    poll();
    return () => {
      cancelled = true;
      clearTimeout(pollTimer.current);
    };
  }, [threadId, loadThread]);

  async function handleStart(event) {
    event.preventDefault();
    setMessage('');
    if (!company.trim()) { setMessage('Company name is required.'); return; }
    if (!jobUrl.trim()) { setMessage('Job URL is required.'); return; }
    const ats = atsFromUrl(jobUrl.trim());
    if (!TEACHER_STUDENT_ATS.has(ats)) {
      setMessage(`This URL looks like a ${ats === 'unknown' ? 'non-Workday' : ats} job. The workflow recorder only supports Workday (*.myworkdayjobs.com). Use Company apply for this job instead.`);
      return;
    }
    setSubmitting(true);
    try {
      const body = { job_url: jobUrl.trim(), job_title: jobTitle.trim() };
      if (profileEmail) body.profile_email = profileEmail;
      const result = await api.post(
        `/api/companies/${encodeURIComponent(company.trim())}/workflow/start`,
        body,
      );
      setThread(null);
      setEditPlaybook('');
      setThreadId(result.thread_id);
    } catch (err) {
      setMessage(err.message || 'Failed to start.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStop() {
    setMessage('');
    try {
      await api.post(
        `/api/companies/${encodeURIComponent(company.trim())}/workflow/stop`,
        { thread_id: threadId },
      );
    } catch (err) {
      setMessage(err.message || 'Failed to stop.');
    }
  }

  async function handleUploadResume() {
    setMessage('');
    try {
      await api.post(
        `/api/companies/${encodeURIComponent(company.trim())}/workflow/upload-resume`,
        { thread_id: threadId },
      );
    } catch (err) {
      setMessage(err.message || 'Upload failed.');
    }
  }

  async function handleResume(event) {
    event.preventDefault();
    setMessage('');
    try {
      await api.post(
        `/api/companies/${encodeURIComponent(company.trim())}/workflow/run`,
        { thread_id: threadId, playbook: editPlaybook },
      );
      setThread((prev) => prev ? { ...prev, status: 'running' } : prev);
      pollTimer.current = setTimeout(() => loadThread(threadId), POLL_INTERVAL);
    } catch (err) {
      setMessage(err.message || 'Failed to resume.');
    }
  }

  const isActive = thread && ACTIVE_STATUSES.has(thread.status);

  return (
    <>
      <PageHeader title="Company workflow" />
      <p className="back-row">
        <Link className="btn" to="/companies">Back to saved jobs</Link>
      </p>
      <p className="muted home-lead">Record a first-run form fill, then replay it for any customer.</p>

      {/* ── Phase 1: Fetch JD ─────────────────────────────────────────── */}
      <Card title="Phase 1 — Fetch job description">
        <form className="add-profile" onSubmit={handleFetchJd}>
          <Field label="Job URL">
            <input
              value={jdUrl}
              onChange={(e) => setJdUrl(e.target.value)}
              placeholder="https://…"
              disabled={!!jdStep && jdStep !== 'done'}
            />
          </Field>
          <Button type="submit" disabled={!!jdStep && jdStep !== 'done'}>
            {jdStep && jdStep !== 'done' ? 'Working…' : 'Fetch JD'}
          </Button>
        </form>

        <FetchProgress step={jdStep} elapsed={jdElapsed} />

        {jdError ? <p className="muted" style={{ color: 'var(--color-error, #c0392b)', marginTop: '0.5rem' }}>{jdError}</p> : null}

        {jdResult ? <JdResult result={jdResult} /> : null}
      </Card>

      {/* ── Phase 2: Pick customers ───────────────────────────────────── */}
      <CustomersCard jobUrl={jdUrl} jdText={jdResult?.jd_text || ''} />

      {/* ── Phase 3: Record ───────────────────────────────────────────── */}
      <Card title="Phase 3 — Start a recording">
        <form className="add-profile" onSubmit={handleStart}>
          <Field label="Company name">
            <input
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="e.g. fico"
            />
          </Field>
          <Field label="Job URL">
            <input
              value={jobUrl}
              onChange={(e) => setJobUrl(e.target.value)}
              placeholder="https://…myworkdayjobs.com/…"
            />
          </Field>
          <Field label="Job title (optional)">
            <input
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Software Engineer"
            />
          </Field>
          <Field label="Teacher profile (optional — used to fill the form on first run)">
            <select value={profileEmail} onChange={(e) => setProfileEmail(e.target.value)}>
              <option value="">— use my own profile —</option>
              {profiles.map((p) => (
                <option key={p.email} value={p.email}>
                  {p.name ? `${p.name} (${p.email})` : p.email}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Starting…' : 'Record'}
          </Button>
        </form>
        {message ? <p className="muted">{message}</p> : null}
      </Card>

      {threadId ? (
        <Card title="Status">
          {thread ? (
            <>
              <p>
                {isActive ? <span className="spinner-inline" /> : null}
                {statusLabel(thread.status)}
              </p>

              {thread.status === 'recording' ? (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                  <Button type="button" onClick={handleUploadResume}>
                    Send resume to browser
                  </Button>
                  <Button type="button" variant="ghost" onClick={handleStop}>
                    Stop recording
                  </Button>
                </div>
              ) : null}

              {thread.status === 'paused' ? (
                <form onSubmit={handleResume}>
                  <Field label="Playbook">
                    <textarea
                      rows={12}
                      style={{ width: '100%', fontFamily: 'monospace', fontSize: '0.85em' }}
                      value={editPlaybook || thread.playbook_text || ''}
                      onChange={(e) => setEditPlaybook(e.target.value)}
                    />
                  </Field>
                  <Button type="submit">Resume</Button>
                </form>
              ) : null}

              {thread.status === 'applied' ? (
                <p className="muted">
                  Family: <strong>{thread.family_label || '(unnamed)'}</strong>
                </p>
              ) : null}

              {thread.status === 'failed' ? (
                <p className="muted">Error: {thread.error_text || 'Unknown error'}</p>
              ) : null}

              {thread.screenshot_path ? (
                <p className="muted">
                  <a
                    href={api.workflowScreenshotUrl(company, threadId)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View screenshot
                  </a>
                </p>
              ) : null}
            </>
          ) : (
            <p className="muted"><span className="spinner-inline" /> Waiting for status…</p>
          )}
        </Card>
      ) : null}
    </>
  );
}
