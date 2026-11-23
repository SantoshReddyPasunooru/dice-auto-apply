import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { jobLabel } from '../lib/jobLinks';

function customerPath(email, jobUrl) {
  return `/profiles/${encodeURIComponent(email)}?job=${encodeURIComponent(jobUrl)}`;
}

// A row is pickable for a given job under the same rule the single-job page uses:
// form-eligible, has a dedicated Chrome profile, and not LLM-rejected for that job.
function isPickableRow(row) {
  return Boolean(row && row.eligible && row.optimize?.status !== 'rejected');
}

export function CompanyApplyBulkPage({ urls }) {
  const navigate = useNavigate();
  // `urls` is a fresh array from the caller every render -- key off its joined value so the
  // load effect below only re-runs when the actual set of job urls changes, not its identity.
  const urlsKey = JSON.stringify([...new Set(urls)]);
  const uniqueUrls = useMemo(() => JSON.parse(urlsKey), [urlsKey]);
  const [snapshots, setSnapshots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [starting, setStarting] = useState(false);
  const [results, setResults] = useState([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage('');
    setResults([]);
    (async () => {
      try {
        const loaded = await Promise.all(uniqueUrls.map(async (url) => {
          let data = await api.get(`/api/job-picks?url=${encodeURIComponent(url)}`);
          if (data?.needs_check) data = await api.post('/api/job-picks/read', { url });
          return { url, job: data.job, customers: data.customers || [] };
        }));
        if (!cancelled) setSnapshots(loaded);
      } catch (err) {
        if (!cancelled) setMessage(err.message || 'Could not read one or more of these jobs. Try again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [uniqueUrls]);

  // Same customer identity across jobs; each carries a map of job url -> that job's own row.
  const customerList = useMemo(() => {
    const byEmail = new Map();
    for (const snap of snapshots) {
      for (const row of snap.customers) {
        if (!byEmail.has(row.email)) byEmail.set(row.email, { email: row.email, name: row.name, perJob: new Map() });
        byEmail.get(row.email).perJob.set(snap.url, row);
      }
    }
    return [...byEmail.values()];
  }, [snapshots]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return customerList;
    return customerList.filter((c) => `${c.name || ''} ${c.email || ''}`.toLowerCase().includes(needle));
  }, [customerList, query]);

  function isPickable(customer) {
    return [...customer.perJob.values()].some(isPickableRow);
  }

  function togglePick(email, checked) {
    setPicked((previous) => {
      const next = new Set(previous);
      if (checked) next.add(email);
      else next.delete(email);
      return next;
    });
  }

  function selectAll(checked) {
    setPicked((previous) => {
      const next = new Set(previous);
      visible.filter(isPickable).forEach((c) => (checked ? next.add(c.email) : next.delete(c.email)));
      return next;
    });
  }

  const pickableVisible = visible.filter(isPickable);
  const pickedPickableVisible = pickableVisible.filter((c) => picked.has(c.email));
  const allVisibleSelected = pickableVisible.length > 0 && pickedPickableVisible.length === pickableVisible.length;

  // One job's start at a time, in order -- so a customer picked across several jobs gets
  // their first job launched and every later one correctly sees them as busy and queues,
  // instead of two starts racing to open the same Chrome profile at once.
  async function startApply() {
    setStarting(true);
    setMessage('');
    const outcomes = [];
    for (const snap of snapshots) {
      const emails = [...picked].filter((email) => isPickableRow(snap.customers.find((r) => r.email === email)));
      if (!emails.length) {
        outcomes.push({ url: snap.url, label: jobLabel(snap.job), skipped: true });
        continue;
      }
      try {
        const result = await api.post('/api/apply-runs/start', { url: snap.url, emails });
        outcomes.push({ url: snap.url, label: jobLabel(snap.job), started: result?.runs?.length || 0 });
      } catch (err) {
        outcomes.push({ url: snap.url, label: jobLabel(snap.job), error: err.message || 'Could not start.' });
      }
    }
    setResults(outcomes);
    setStarting(false);
    if (!outcomes.some((outcome) => outcome.error)) navigate('/dashboard');
  }

  const pickedCount = picked.size;

  return (
    <>
      <PageHeader title="Company apply" badge={<Badge tone="connected">Ready</Badge>} />
      <div className="job-strip">
        <Link to="/companies">← Saved jobs</Link>
        <span className="job-strip-title">{uniqueUrls.length} jobs selected</span>
      </div>

      {loading ? <p className="muted">Reading {uniqueUrls.length} jobs&apos; questions. Then you can pick customers.</p> : null}
      {message ? <p className="muted">{message}</p> : null}

      {!loading && snapshots.length ? (
        <Card title="Customers">
          <div className="toolbar">
            <Field label="Search">
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or email" />
            </Field>
            <div className="toolbar-actions">
              <span className="muted">
                {customerList.length} customer{customerList.length === 1 ? '' : 's'}
                {pickedCount ? ` · ${pickedCount} picked` : ''}
              </span>
            </div>
          </div>

          {visible.length ? (
            <div className="table-wrap">
              <table className="customer-table">
                <thead>
                  <tr>
                    <th>
                      {pickableVisible.length > 0 && (
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={(event) => selectAll(event.target.checked)}
                          title="Select all eligible for at least one job"
                        />
                      )}
                    </th>
                    <th>Name</th>
                    {snapshots.map((snap) => (
                      <th key={snap.url} title={snap.url}>{jobLabel(snap.job)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((customer) => (
                    <tr key={customer.email}>
                      <td>
                        {isPickable(customer) ? (
                          <input
                            type="checkbox"
                            checked={picked.has(customer.email)}
                            onChange={(event) => togglePick(customer.email, event.target.checked)}
                            title="Pick this customer"
                          />
                        ) : null}
                      </td>
                      <td>
                        <strong>{customer.name}</strong>
                        <div className="muted">{customer.email}</div>
                      </td>
                      {snapshots.map((snap) => {
                        const row = customer.perJob.get(snap.url);
                        if (!row) return <td key={snap.url} className="muted">--</td>;
                        if (row.gate_rejected) {
                          return (
                            <td key={snap.url}>
                              <Badge tone="disconnected">Ineligible</Badge>
                            </td>
                          );
                        }
                        if (isPickableRow(row)) {
                          return (
                            <td key={snap.url}>
                              <span className="tick" role="img" aria-label="Eligible for this job" title="Eligible for this job">✓</span>
                            </td>
                          );
                        }
                        return (
                          <td key={snap.url}>
                            <Link className="btn btn-ghost" to={customerPath(customer.email, snap.url)}>Complete profile</Link>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">{query ? 'No customers match that search.' : 'Add customers in Profiles first.'}</p>
          )}

          <div className="toolbar-actions" style={{ marginTop: 16 }}>
            <Button type="button" disabled={pickedCount === 0 || starting} onClick={startApply}>
              {starting
                ? 'Starting…'
                : pickedCount > 0
                  ? `Start application for ${pickedCount} customer${pickedCount === 1 ? '' : 's'} across ${snapshots.length} jobs`
                  : 'Pick at least one customer'}
            </Button>
          </div>

          {results.length > 0 && (
            <div aria-live="polite" role="status" style={{ marginTop: 12 }}>
              {results.map((result) => (
                <p key={result.url}>
                  <strong>{result.label}</strong>:{' '}
                  {result.error
                    ? `Failed — ${result.error}`
                    : result.skipped
                      ? 'Skipped — none of the picked customers are eligible for this job'
                      : `${result.started} run${result.started === 1 ? '' : 's'} created`}
                </p>
              ))}
              {results.some((result) => result.error) && (
                <p><Link to="/dashboard">Watch live status on the Dashboard</Link> · <Link to="/companies">View and manage runs</Link></p>
              )}
            </div>
          )}

          <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>
            A customer picked for several jobs applies to one at a time -- the rest wait in their Dashboard queue and start automatically.
          </p>
        </Card>
      ) : null}

      {!loading && !snapshots.length ? (
        <Card title="Could not read these jobs">
          <p className="muted">Could not read these jobs. Go back and try again.</p>
          <Link className="btn" to="/companies">Back to saved jobs</Link>
        </Card>
      ) : null}
    </>
  );
}
