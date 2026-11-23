import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { jobLabel, readSelectedJobUrl, writeSelectedJobUrl } from '../lib/jobLinks';
import { CompanyApplyBulkPage } from './CompanyApplyBulkPage';

function customerPath(email, jobUrl) {
  const path = `/profiles/${encodeURIComponent(email)}`;
  if (!jobUrl) return path;
  return `${path}?job=${encodeURIComponent(jobUrl)}`;
}

function OptimizeCell({ person, jobUrl }) {
  const opt = person.optimize || {};
  if (!person.eligible || person.gate_rejected) {
    return <span className="muted" style={{ fontSize: 12 }}>--</span>;
  }
  if (opt.status === 'profile_incomplete') {
    return <span className="muted" style={{ fontSize: 12 }}>--</span>;
  }
  if (opt.status === 'no_resume') {
    return (
      <Link to={customerPath(person.email, jobUrl)} style={{ fontSize: 12 }}>
        Upload resume
      </Link>
    );
  }
  if (opt.status === 'rejected') {
    return (
      <>
        <Badge tone="disconnected">Ineligible</Badge>
        {opt.rejection_reason && (
          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{opt.rejection_reason}</div>
        )}
      </>
    );
  }
  if (opt.status === 'optimized') {
    const before = opt.ats_before != null ? `${opt.ats_before}%` : null;
    const after = opt.ats_after != null ? `${opt.ats_after}%` : null;
    const label = before && after ? `${before} → ${after}` : after || 'Optimized';
    return (
      <Link to={customerPath(person.email, jobUrl)}>
        <Badge tone="connected">ATS {label}</Badge>
      </Link>
    );
  }
  // ready
  return (
    <Link className="btn" to={customerPath(person.email, jobUrl)} style={{ whiteSpace: 'nowrap' }}>
      Optimize resume
    </Link>
  );
}

export function CompanyApplyCustomersPage() {
  const [params] = useSearchParams();
  const urls = params.getAll('url');
  if (urls.length > 1) return <CompanyApplyBulkPage urls={urls} />;
  return <CompanyApplyCustomersSinglePage />;
}

function CompanyApplyCustomersSinglePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const jobUrl = params.get('url') || readSelectedJobUrl();
  const workdayJob = (() => { try { const host = new URL(jobUrl).hostname; return ['myworkdayjobs.com', 'myworkdaysite.com'].some((domain) => host === domain || host.endsWith(`.${domain}`)); } catch { return false; } })();
  const [snapshot, setSnapshot] = useState(null);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [checking, setChecking] = useState(Boolean(jobUrl));
  const [starting, setStarting] = useState(false);
  const [started, setStarted] = useState(0);
  const [applyRuns, setApplyRuns] = useState([]);
  const [stopping, setStopping] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [progressWarning, setProgressWarning] = useState('');
  const [startTime, setStartTime] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const hasMonitoredRuns=applyRuns.some(run=>run.status!=='stopped');
  const pausedApply=applyRuns.some(run=>['needs_input','error','waiting'].includes(run.status));
  const activeApply = applyRuns.some((run) => ['opening', 'filling', 'logging_in', 'awaiting_auth'].includes(run.status));

  useEffect(() => {
    if (!startTime || (!starting && !activeApply)) return;
    const tick = () => setElapsed(Math.floor((Date.now() - startTime) / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [startTime, starting, activeApply]);

  useEffect(() => {
    if (!applyRuns.length || !hasMonitoredRuns) return;
    let cancelled = false;
    let timer;
    async function poll() {
      const slow = setTimeout(() => {
        if (!cancelled) setProgressWarning('The server is slow to report progress. Last confirmed statuses are shown below. Avoid starting again.');
      }, 10000);
      try {
        const result = await api.get(`/api/apply-runs?url=${encodeURIComponent(jobUrl)}`);
        if (!cancelled) {
          setApplyRuns((previous) => previous.map((run) => result.runs?.find((next) => next.id === run.id) || run));
          setProgressWarning('');
        }
      } catch (err) {
        if (!cancelled) setProgressWarning(`Could not refresh progress: ${err.message}. Last confirmed statuses are shown below.`);
      } finally {
        clearTimeout(slow);
        if (!cancelled) timer = setTimeout(poll, 2500);
      }
    }
    poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [jobUrl, hasMonitoredRuns, applyRuns.length]);


  useEffect(() => {
    if (!jobUrl) return;
    let cancelled = false;
    api.get(`/api/apply-runs?url=${encodeURIComponent(jobUrl)}`).then((result) => {
      if (!cancelled) {
        const activeRuns = (result.runs || []).filter((run) => run.status !== 'stopped');
        setApplyRuns(activeRuns);
        setStarted(activeRuns.length);
      }
    }).catch((error) => { if (!cancelled) setProgressWarning(`Could not restore sign-in tasks: ${error.message}`); });
    return () => { cancelled = true; };
  }, [jobUrl]);

  // AI fill-all state
  const [filling, setFilling] = useState(false);
  const [fillSummary, setFillSummary] = useState(null); // { eligible, manual }

  // Optimize-all state
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeSummary, setOptimizeSummary] = useState(null); // { optimized, rejected, errored }

  async function readFields(url, force = false) {
    const data = await api.post('/api/job-picks/read', { url, force });
    setSnapshot(data);
    if (data?.job?.url) writeSelectedJobUrl(data.job.url);
    return data;
  }

  async function checkJob(url, force = false) {
    setChecking(true);
    setMessage('');
    try {
      await readFields(url, force);
    } catch (err) {
      setMessage(err.message || 'Could not read this job. Try again.');
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setMessage('');
    setSnapshot(null);
    setFillSummary(null);
    setOptimizeSummary(null);
    if (!jobUrl) {
      setChecking(false);
      return undefined;
    }
    setChecking(true);
    (async () => {
      try {
        const data = await api.get(`/api/job-picks?url=${encodeURIComponent(jobUrl)}`);
        if (cancelled) return;
        setSnapshot(data);
        if (data?.job?.url) writeSelectedJobUrl(data.job.url);
        if (!data?.needs_check) return;
        const checked = await api.post('/api/job-picks/read', { url: jobUrl });
        if (cancelled) return;
        setSnapshot(checked);
        if (checked?.job?.url) writeSelectedJobUrl(checked.job.url);
      } catch (err) {
        if (!cancelled) setMessage(err.message || 'Could not read this job. Try again.');
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => { cancelled = true; };
  }, [jobUrl]);

  const customers = snapshot?.customers || [];
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return customers;
    return customers.filter((person) => {
      const hay = `${person.name || ''} ${person.email || ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [customers, query]);

  // A customer can be picked only if they are form-eligible and not LLM-rejected.
  function isPickable(person) {
    return person.eligible && person.optimize?.status !== 'rejected';
  }

  async function togglePick(person, checked) {
    if (!isPickable(person)) {
      setMessage('This person is not ready. Complete profile first.');
      return;
    }
    const current = new Set(customers.filter((row) => row.picked).map((row) => row.email));
    if (checked) current.add(person.email);
    else current.delete(person.email);
    setMessage('');
    try {
      const data = await api.put('/api/job-picks', { url: jobUrl, emails: [...current] });
      setSnapshot(data);
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function selectAll(checked) {
    const pickableEmails = visible.filter(isPickable).map((r) => r.email);
    const current = new Set(customers.filter((row) => row.picked).map((row) => row.email));
    if (checked) pickableEmails.forEach((e) => current.add(e));
    else pickableEmails.forEach((e) => current.delete(e));
    setMessage('');
    try {
      const data = await api.put('/api/job-picks', { url: jobUrl, emails: [...current] });
      setSnapshot(data);
    } catch (err) {
      setMessage(err.message);
    }
  }

  // AI-fill all incomplete customers at once.
  async function fillAllProfiles() {
    setFilling(true);
    setFillSummary(null);
    setMessage('');
    try {
      const result = await api.post('/api/job-picks/fill-profiles', { url: jobUrl });
      setSnapshot(result);
      let eligible = 0;
      let manual = 0;
      for (const fr of result.fill_results || []) {
        if (fr.now_eligible) eligible += 1;
        else manual += 1;
      }
      setFillSummary({ eligible, manual });
    } catch (err) {
      setMessage(err.message || 'Could not fill profiles. Try again.');
    } finally {
      setFilling(false);
    }
  }

  // Optimize all eligible customers' resumes at once.
  async function optimizeAll() {
    setOptimizing(true);
    setOptimizeSummary(null);
    setMessage('');
    try {
      const result = await api.post('/api/job-picks/optimize-all', { url: jobUrl });
      setSnapshot(result);
      let optimized = 0;
      let rejected = 0;
      let errored = 0;
      for (const r of result.optimize_results || []) {
        if (r.status === 'optimized') optimized += 1;
        else if (r.status === 'rejected') rejected += 1;
        else errored += 1;
      }
      setOptimizeSummary({ optimized, rejected, errored });
    } catch (err) {
      setMessage(err.message || 'Could not optimize resumes. Try again.');
    } finally {
      setOptimizing(false);
    }
  }

  async function stopAllRuns() {
    setStopping(true);
    setApplyError('');
    try {
      const result = await api.post('/api/apply-runs/stop-all', {});
      setApplyRuns((previous) => previous.map((run) => ({ ...run, status: 'stopped', error: null })));
      if (result.errors?.length) setApplyError(result.errors.map((error) => `${error.email}: ${error.error}`).join('; '));
      else setProgressWarning(`Stopped ${result.stopped} old and current runs and closed their automation Chrome sessions.`);
    } catch (error) {
      setApplyError(`Could not stop all runs: ${error.message}`);
    } finally { setStopping(false); }
  }

  async function startApply() {
    const pickedEmails = customers.filter((row) => row.picked).map((row) => row.email);
    if (!pickedEmails.length) return;
    setStarting(true);
    setApplyError('');
    setApplyRuns([]);
    setProgressWarning('');
    setStartTime(Date.now());
    setElapsed(0);
    setMessage('');
    setStarted(0);
    try {
      const result = await api.post('/api/apply-runs/start', { url: jobUrl, emails: pickedEmails });
      setApplyRuns(result?.runs || []);
      setStarted(result?.runs?.length || 0);
      navigate('/dashboard');
    } catch (err) {
      setApplyError(err.message || 'Could not start apply.');
    } finally {
      setStarting(false);
    }
  }

  const selectAllRef = useRef(null);

  const job = snapshot?.job;
  const pickedCount = snapshot?.picked_count || 0;
  const readyList = Boolean(job && !snapshot?.needs_check && !checking);
  const incompleteCount = customers.filter((c) => !c.eligible && !c.gate_rejected).length;
  const readyOptimizeCount = customers.filter((c) => c.eligible && c.optimize?.status === 'ready').length;

  const pickableVisible = visible.filter(isPickable);
  const pickedPickableVisible = pickableVisible.filter((p) => p.picked);
  const allVisibleSelected = pickableVisible.length > 0 && pickedPickableVisible.length === pickableVisible.length;
  const someVisibleSelected = pickedPickableVisible.length > 0 && !allVisibleSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  return (
    <>
      <PageHeader
        title="Company apply"
        badge={<Badge tone="connected">Ready</Badge>}
      />
      <div className="job-strip">
        <Link to="/companies">← Saved jobs</Link>
        {job ? <span className="job-strip-title">{jobLabel(job)}</span> : null}
        {job ? <a className="job-strip-url" href={job.url} target="_blank" rel="noreferrer">{job.url}</a> : null}
        {readyList ? (
          <Button type="button" variant="ghost" onClick={() => checkJob(jobUrl, true)}>Check again</Button>
        ) : null}
      </div>

      {checking ? <p className="muted">Reading this job&apos;s questions. Then you can pick customers.</p> : null}
      {message ? <p className="muted">{message}</p> : null}

      {readyList ? (
        <Card title="Customers">
          <div className="toolbar">
            <Field label="Search">
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or email" />
            </Field>
            <div className="toolbar-actions">
              <span className="muted">
                {customers.length} customer{customers.length === 1 ? '' : 's'}
                {pickedCount ? ` · ${pickedCount} picked` : ''}
              </span>
              {incompleteCount > 0 && (
                <Button type="button" variant="ghost" disabled={filling} onClick={fillAllProfiles}>
                  {filling
                    ? `Filling ${incompleteCount} profile${incompleteCount === 1 ? '' : 's'} with AI...`
                    : `Complete ${incompleteCount} profile${incompleteCount === 1 ? '' : 's'} with AI`}
                </Button>
              )}
              {readyOptimizeCount > 0 && (
                <Button type="button" variant="ghost" disabled={optimizing} onClick={optimizeAll}>
                  {optimizing
                    ? `Optimizing ${readyOptimizeCount} resume${readyOptimizeCount === 1 ? '' : 's'}...`
                    : `Optimize ${readyOptimizeCount} resume${readyOptimizeCount === 1 ? '' : 's'}`}
                </Button>
              )}
            </div>
          </div>

          {fillSummary && (
            <p className="muted" style={{ fontSize: 13 }}>
              AI fill done.
              {fillSummary.eligible > 0 && ` ${fillSummary.eligible} customer${fillSummary.eligible === 1 ? '' : 's'} now eligible.`}
              {fillSummary.manual > 0 && ` ${fillSummary.manual} still need${fillSummary.manual === 1 ? 's' : ''} manual input -- click Complete profile to fill in.`}
            </p>
          )}

          {optimizeSummary && (
            <p className="muted" style={{ fontSize: 13 }}>
              Optimization done.
              {optimizeSummary.optimized > 0 && ` ${optimizeSummary.optimized} resume${optimizeSummary.optimized === 1 ? '' : 's'} optimized.`}
              {optimizeSummary.rejected > 0 && ` ${optimizeSummary.rejected} rejected (ineligible for this role).`}
              {optimizeSummary.errored > 0 && ` ${optimizeSummary.errored} failed -- try Optimize resume individually.`}
            </p>
          )}

          {visible.length ? (
            <div className="table-wrap">
              <table className="customer-table">
                <thead>
                  <tr>
                    <th>
                      {pickableVisible.length > 0 && (
                        <input
                          ref={selectAllRef}
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={(e) => selectAll(e.target.checked)}
                          title="Select all eligible"
                        />
                      )}
                    </th>
                    <th>Name</th>
                    <th>Profile</th>
                    <th>Optimize resume</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((person) => {
                    const chromeReady = person.chrome_profile === 'Customer automation';
                    const profileComplete = person.eligible && chromeReady && !person.gate_rejected;
                    return (
                      <tr key={person.email}>
                        <td>
                          {isPickable(person) ? (
                            <input
                              type="checkbox"
                              checked={Boolean(person.picked)}
                              onChange={(event) => togglePick(person, event.target.checked)}
                              title="Pick this customer"
                            />
                          ) : null}
                        </td>
                        <td>
                          <strong>{person.name}</strong>
                          <div className="muted">{person.email}</div>
                        </td>
                        <td>
                          {person.gate_rejected ? (
                            <>
                              <Badge tone="disconnected">Ineligible</Badge>
                              <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{person.gate_reason}</div>
                            </>
                          ) : profileComplete ? (
                            <span className="tick" role="img" aria-label="Profile complete" title="Profile complete">✓</span>
                          ) : (
                            <Link className="btn btn-ghost" to={customerPath(person.email, jobUrl)}>Complete profile</Link>
                          )}
                        </td>
                        <td>
                          <OptimizeCell person={person} jobUrl={jobUrl} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">{query ? 'No customers match that search.' : 'Add customers in Profiles first.'}</p>
          )}

          <div className="toolbar-actions" style={{ marginTop: 16 }}>
            <Button
              type="button"
              disabled={pickedCount === 0 || starting || activeApply || pausedApply || stopping}
              onClick={startApply}
            >
              {starting
                ? `Waiting for server… ${elapsed}s`
                : activeApply ? 'Application task running — see live status below' : pausedApply ? 'Existing task paused or ready for review — see below'
                : pickedCount > 0
                  ? `Start application for ${pickedCount} customer${pickedCount === 1 ? '' : 's'}`
                  : 'Start apply'}
            </Button>
            <Button type="button" variant="ghost" disabled={stopping} onClick={stopAllRuns}>
              {stopping ? 'Stopping runs and closing Chrome…' : 'Stop all old runs and close Chrome'}
            </Button>
          </div>
          <div aria-live="polite" role="status" style={{ marginTop: 8 }}>
            {starting && <p>Request sent. Waiting for the server to confirm customer checks and create runs. {elapsed}s elapsed.</p>}
            {starting && elapsed >= 15 && <p>Taking longer than expected. Chrome launch is not yet confirmed. Keep this page open and avoid starting again.</p>}
            {applyError && <p role="alert" style={{ color: 'var(--danger, #f87171)' }}>Could not start apply: {applyError}</p>}
            {progressWarning && <p>{progressWarning}</p>}
            {started > 0 && <p>{started} customer runs created. {activeApply ? `${elapsed}s elapsed.` : 'See results below.'}</p>}
            {applyRuns.map((run) => <div key={run.id} className="application-run">
              <strong>{run.email}</strong>: {{ opening: 'Opening Chrome / employer sign-in', awaiting_auth: 'Checking the application workflow', filling: 'Filling application', logging_in: 'Signing in to job site', needs_input: 'Paused — input or recovery needed', needs_signup: 'Action needed: create job-site account', waiting: 'Ready for review', error: 'Failed', stopped: 'Stopped' }[run.status] || run.status}
              {run.error && <span> — {run.error}</span>}
              {/password|credentials?|account.*locked/i.test(run.error || '') && !/OpenRouter|AI provider|decision model/i.test(run.error || '') && <Link to={customerPath(run.email, run.job_url)}>Update employer password</Link>}
              <Button type="button" onClick={async () => { try { await api.post(`/api/apply-runs/${run.id}/stop`, {}); setApplyRuns((previous) => previous.map((item) => item.id === run.id ? { ...item, status: 'stopped', error: null } : item)); } catch (error) { setApplyError(error.message); } }}>Stop this task</Button>
              <Button type="button" onClick={() => api.post(`/api/apply-runs/${run.id}/focus`, {}).catch((error) => setApplyError(error.message))}>Open Chrome</Button>
            </div>)}
            {started > 0 && <p><Link to="/dashboard">Watch live status on the Dashboard</Link> · <Link to="/companies">View and manage runs</Link></p>}
            {!starting && !started && !applyError && <p className="muted">{workdayJob ? 'The bot opens the selected job in customer Chrome, signs in, applies manually, and fills each page until final review. You submit the application.' : 'Click Start apply to open Chrome and fill the form for each customer.'}</p>}
          </div>
        </Card>
      ) : null}

      {!jobUrl ? (
        <Card title="Pick a job first">
          <p className="muted">Pick a job first. Then you can pick customers for it.</p>
          <Link className="btn" to="/companies">Back to saved jobs</Link>
        </Card>
      ) : null}

      {job && snapshot?.needs_check && !checking ? (
        <Card title="Could not read this job">
          <p className="muted">Could not read this job. Try again.</p>
          <Button type="button" onClick={() => checkJob(jobUrl, true)}>Try again</Button>
        </Card>
      ) : null}
    </>
  );
}
