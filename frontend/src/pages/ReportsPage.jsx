import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { useProfile } from '../context/ProfileContext';

function todayLocal() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().slice(0, 10);
}

function formatDate(value) {
  if (!value) return '';
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

export function ReportsPage() {
  const { customers } = useProfile();
  const [email, setEmail] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [files, setFiles] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  // Picking a whole folder needs webkitdirectory, a non-standard DOM property React's JSX
  // props won't reliably set -- it has to be assigned directly on the element after mount.
  const folderInputRef = useRef(null);
  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.webkitdirectory = true;
      folderInputRef.current.directory = true;
    }
  }, []);

  const sortedCustomers = useMemo(
    () => [...customers].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email)),
    [customers],
  );

  // Every job here comes from a screenshot the admin took themselves as evidence of an
  // application they completed by hand (Lever, or anything else outside this app's own
  // automation) -- there's no apply_runs row behind any of it, so nothing is fetched from
  // or deleted on the server. Each "Generate report" call re-reads the uploaded images
  // fresh; closing the page without saving loses nothing that wasn't already just the
  // admin's own screenshots on disk.
  async function generate(event) {
    event.preventDefault();
    if (!email) {
      setMessage('Pick a customer.');
      return;
    }
    if (!files.length) {
      setMessage('Choose a folder of screenshots first.');
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const body = new FormData();
      body.append('email', email);
      body.append('date', date);
      for (const file of files) body.append('screenshots', file);
      const data = await api.postForm('/api/reports/analyze-evidence', body);
      setReport(data);
      setSelected(new Set());
    } catch (err) {
      setMessage(err.message);
      setReport(null);
    } finally {
      setLoading(false);
    }
  }

  function toggleOne(id) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => (
      current.size === (report?.jobs.length || 0) ? new Set() : new Set(report.jobs.map((job) => job.id))
    ));
  }

  // Purely a client-side dismissal now -- a screenshot the vision read misidentified, or
  // matched to the wrong saved posting, just drops out of this report; there's no server
  // record behind any row here to delete.
  function removeJobs(ids) {
    if (!ids.length || !report) return;
    setReport((current) => ({ ...current, jobs: current.jobs.filter((job) => !ids.includes(job.id)) }));
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) next.delete(id);
      return next;
    });
  }

  return (
    <>
      <PageHeader title="Reports" />
      <p className="muted home-lead">Upload a folder of your own screenshots proving a job was completed -- each one is read automatically and matched to its saved job posting.</p>

      <Card title="Generate a report">
        <form className="form-grid" onSubmit={generate}>
          <Field label="Name">
            <select value={email} onChange={(event) => setEmail(event.target.value)}>
              <option value="">Select a customer…</option>
              {sortedCustomers.map((person) => (
                <option key={person.email} value={person.email}>{person.name || person.email}</option>
              ))}
            </select>
          </Field>
          <Field label="Date">
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="Folder of screenshots">
            <input
              ref={folderInputRef}
              type="file"
              multiple
              accept="image/*"
              onChange={(event) => setFiles([...event.target.files].filter((file) => file.type.startsWith('image/')))}
            />
            {files.length ? <p className="muted" style={{ marginTop: 4 }}>{files.length} screenshot{files.length === 1 ? '' : 's'} selected</p> : null}
          </Field>
          <Button type="submit" disabled={loading}>{loading ? 'Analyzing…' : 'Generate report'}</Button>
        </form>
        {message ? <p className="muted">{message}</p> : null}
      </Card>

      {report ? (
        <Card title="Report">
          <div className="passport-score-row">
            <div>
              <h2 style={{ margin: 0 }}>{report.customer.name}</h2>
              <p className="muted" style={{ margin: '4px 0 0' }}>{report.customer.email} &middot; {formatDate(report.date)}</p>
            </div>
            <span style={{ display: 'inline-flex', gap: 8 }}>
              {selected.size > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  title="Drops these rows from this report -- doesn't delete anything, just screenshots that were misread or don't belong"
                  onClick={() => removeJobs([...selected])}
                >
                  Remove selected ({selected.size})
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={() => window.print()}>Print PDF</Button>
            </span>
          </div>

          {report.jobs.length ? (
            <div className="table-wrap">
              <table className="customer-table">
                <thead>
                  <tr>
                    <th><input type="checkbox" checked={selected.size === report.jobs.length} onChange={toggleAll} /></th>
                    <th>Job title</th>
                    <th>Client name</th>
                    <th>Date posted</th>
                    <th>Job link</th>
                  </tr>
                </thead>
                <tbody>
                  {report.jobs.map((job) => (
                    <tr key={job.id}>
                      <td><input type="checkbox" checked={selected.has(job.id)} onChange={() => toggleOne(job.id)} /></td>
                      <td><strong>{job.job_title || '—'}</strong></td>
                      <td>{job.company || '—'}</td>
                      <td className="muted">{job.posted_date || '—'}</td>
                      <td>
                        {job.job_url ? (
                          <a href={job.job_url} target="_blank" rel="noreferrer">{job.job_url}</a>
                        ) : (
                          <span className="muted" title="No saved job posting matched this screenshot -- check the filename/company below and link it by hand">No match found — {job.filename}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">No screenshots left in this report.</p>
          )}

          {report.jobs.length ? (
            <div style={{ marginTop: 24 }}>
              <h3>Submission proof</h3>
              {report.jobs.map((job) => (
                <div key={job.id} style={{ marginBottom: 24 }}>
                  <p><strong>{job.job_title || job.filename}</strong>{job.company ? ` · ${job.company}` : ''}</p>
                  <img
                    src={job.screenshot}
                    alt={`Submission proof for ${job.job_title || job.filename}`}
                    style={{ maxWidth: '100%', width: 720, border: '1px solid var(--border)', borderRadius: 8, display: 'block' }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    style={{ marginTop: 8 }}
                    onClick={() => removeJobs([job.id])}
                  >
                    Remove from report
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </Card>
      ) : null}

      {report ? <PrintableReport report={report} /> : null}
    </>
  );
}

// Hidden on screen (see .print-profile in app.css, reused here) and shown only when
// "Print PDF" triggers window.print() -- the on-screen view above already looks like a
// report, but it's dark-themed and includes the Generate-report form above it; this is a
// dedicated flat version for an actual printout/PDF, same pattern as the Core Profile
// "Print PDF" button.
function PrintableReport({ report }) {
  return (
    <div className="print-profile">
      <h1>Daily Application Report</h1>
      <p className="print-meta">{report.customer.name} ({report.customer.email}) &middot; {formatDate(report.date)}</p>

      <div className="print-section">
        <h2>Jobs submitted</h2>
        {report.jobs.length ? (
          <table className="print-report-table">
            <thead>
              <tr><th>Job title</th><th>Client name</th><th>Date posted</th><th>Job link</th></tr>
            </thead>
            <tbody>
              {report.jobs.map((job) => (
                <tr key={job.id}>
                  <td>{job.job_title || '—'}</td>
                  <td>{job.company || '—'}</td>
                  <td>{job.posted_date || '—'}</td>
                  <td>{job.job_url || `No match found — ${job.filename}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p>No screenshots left in this report.</p>}
      </div>

      {report.jobs.length ? (
        <div className="print-section">
          <h2>Submission proof</h2>
          {report.jobs.map((job) => (
            <div key={job.id} style={{ marginBottom: 16, breakInside: 'avoid' }}>
              <p style={{ fontWeight: 600, marginBottom: 6 }}>{job.job_title || job.filename}{job.company ? ` · ${job.company}` : ''}</p>
              <img src={job.screenshot} alt={`Submission proof for ${job.job_title || job.filename}`} style={{ maxWidth: '100%' }} />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
