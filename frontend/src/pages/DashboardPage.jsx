import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { Section } from '../components/ui/Section';
import { StageOneMonitor } from '../components/StageOneMonitor';
import { atsFromUrl } from '../lib/atsDetect';
import { derivedCompany, jobLabel } from '../lib/jobLinks';
import { useProfile } from '../context/ProfileContext';

const STATUS_LABELS = {
  opening: 'Opening Chrome / employer sign-in',
  awaiting_auth: 'Checking the application workflow',
  filling: 'Filling application',
  logging_in: 'Signing in to job site',
  needs_input: 'Paused — input or recovery needed',
  needs_signup: 'Action needed: create job-site account',
  continuing: 'New page detected — resuming shortly',
  waiting: 'Ready for review',
  error: 'Failed',
  stopped: 'Stopped',
  paused: 'Paused by admin',
  submitted: 'Submitted',
};

const STATUS_TONE = {
  filling: 'running',
  logging_in: 'running',
  opening: 'paused',
  awaiting_auth: 'paused',
  continuing: 'paused',
  waiting: 'connected',
  needs_input: 'paused',
  needs_signup: 'paused',
  error: 'disconnected',
  stopped: 'stopped',
  paused: 'paused',
  submitted: 'connected',
};

// Pause is offered for anything actively in progress (including an automatic
// needs_input/error pause the admin wants to hand off manually); Continue only
// applies once it's actually in that admin-paused state.
const PAUSABLE_STATUSES = ['opening', 'awaiting_auth', 'filling', 'logging_in', 'continuing', 'needs_signup', 'needs_input', 'error', 'waiting'];

// Groups "Currently applying" into the buckets an admin actually acts on differently:
// jobs quietly running need no attention, the other three each call for a different
// action (review, a decision, or investigating a failure).
const STATUS_GROUPS = [
  { key: 'ready', title: 'Ready for review', statuses: ['waiting'] },
  { key: 'input_needed', title: 'Input needed', statuses: ['needs_input', 'needs_signup', 'paused'] },
  { key: 'failed', title: 'Failed jobs', statuses: ['error'] },
  { key: 'in_progress', title: 'In progress', statuses: ['opening', 'awaiting_auth', 'filling', 'logging_in', 'continuing'] },
];
function groupKeyForStatus(status) {
  return STATUS_GROUPS.find((group) => group.statuses.includes(status))?.key || 'in_progress';
}

function formatRunDate(value) {
  if (!value) return '';
  const date = new Date(String(value).replace(' ', 'T') + 'Z');
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function customerPath(email, jobUrl) {
  const path = `/profiles/${encodeURIComponent(email)}`;
  return jobUrl ? `${path}?job=${encodeURIComponent(jobUrl)}` : path;
}

function RunRow({ run, onStop, stopping, onPause, pausing, onContinue, continuing, onUploadResume, uploadingResume, uploadedResumePath, onFocus, focusing, onCaptureScreenshot, capturingScreenshot, screenshotResult, onPickUploadResume, pickingResume, pickedResumeResult, onMarkSubmitted, markingSubmitted }) {
  const isStage1 = atsFromUrl(run.job_url) === 'workday';
  const isPaused = run.status === 'paused';
  // 'submitted' (set once a screenshot capture confirms a real "application submitted"
  // page) is done, same as an admin-stopped run -- no more actions make sense on it, and
  // the "Previously applied" row that renders it doesn't wire up these handlers at all.
  const isFinished = run.status === 'stopped' || run.status === 'submitted';
  // The automated Chrome window's native file picker is intercepted by Playwright for
  // the whole life of every tab it manages (so it can supply files to its OWN clicks
  // programmatically) -- a human clicking the page's own upload control in that same
  // window can never see a real dialog either. This button uploads through that same
  // working mechanism instead. Workday runs have their own separate resume-handling
  // path, so it's left out here.
  const canUploadResume = !isStage1 && !isFinished && run.batch_session && run.tab_index != null;
  const canFocus = !isFinished && run.batch_session && run.tab_index != null;
  // Same underlying action as un-pausing ("Continue task" below) -- the fill loop just
  // picks up whatever's currently on the page and keeps going until the next field it
  // can't answer or page it can't get past, same as "Continue task" does for an
  // admin-initiated pause. Separate label because a job sitting here was never paused by
  // anyone; the bot itself stopped on it, so "trigger the bot again" reads more clearly
  // than "continue" would. Every "Currently applying" status gets this EXCEPT the ones
  // where a worker is already actively running (opening/awaiting_auth/filling/logging_in/
  // continuing) and 'paused' (which already has its own identical-action "Continue task"
  // button right above, so showing both here would just be the same button twice).
  const canTriggerBot = ['needs_input', 'needs_signup', 'error', 'waiting'].includes(run.status);
  const company = derivedCompany({ url: run.job_url, company: run.company });
  const title = jobLabel({ url: run.job_url, title: run.job_title, company: run.company });
  return (
    <Section
      title={company && !title.includes(company) ? `${title} · ${company}` : title}
      subtitle={<span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
        <span className="muted">{formatRunDate(run.started_at)}</span>
        <Badge tone={STATUS_TONE[run.status] || 'stopped'}>{STATUS_LABELS[run.status] || run.status}</Badge>
      </span>}
    >
      {run.error && <p className="muted">{run.error}</p>}
      {run.resume_path && <p className="muted">Resume: {run.resume_path}</p>}
      {uploadedResumePath && <p className="muted">Resume uploaded from: {uploadedResumePath}</p>}
      {pickedResumeResult && <p className="muted">{pickedResumeResult}</p>}
      {screenshotResult && <p className="muted">{screenshotResult}</p>}
      <StageOneMonitor runId={run.id} active={!isFinished} allowRecoveryActions={isStage1} />
      <div className="customer-actions" style={{ marginTop: 12 }}>
        <Link to={customerPath(run.email, run.job_url)}>Open customer profile</Link>
        {canFocus && (
          <Button type="button" variant="ghost" disabled={focusing} onClick={() => onFocus(run.id)}>
            {focusing ? 'Opening…' : 'Open in Chrome'}
          </Button>
        )}
        {canFocus && (
          <Button type="button" variant="ghost" disabled={capturingScreenshot} onClick={() => onCaptureScreenshot(run.id)}>
            {capturingScreenshot ? 'Capturing…' : 'Capture screenshot'}
          </Button>
        )}
        {canFocus && (
          <Button
            type="button" variant="ghost" disabled={markingSubmitted}
            title="For when you submitted this yourself and the automatic check hasn't caught up -- saves this page as proof and moves the job to Previously applied"
            onClick={() => onMarkSubmitted(run.id)}
          >
            {markingSubmitted ? 'Saving…' : 'I submitted this'}
          </Button>
        )}
        {isPaused && (
          <Button type="button" variant="ghost" disabled={continuing} onClick={() => onContinue(run.id)}>
            {continuing ? 'Continuing…' : 'Continue task'}
          </Button>
        )}
        {canTriggerBot && (
          <Button
            type="button" variant="ghost" disabled={continuing}
            title="Resumes automatic filling from the current page, continuing until the next field it needs you for or page it can't get past"
            onClick={() => onContinue(run.id)}
          >
            {continuing ? 'Starting…' : 'Trigger bot'}
          </Button>
        )}
        {!isPaused && PAUSABLE_STATUSES.includes(run.status) && (
          <Button type="button" variant="ghost" disabled={pausing} onClick={() => onPause(run.id)}>
            {pausing ? 'Pausing…' : 'Pause task'}
          </Button>
        )}
        {canUploadResume && (
          <Button type="button" variant="ghost" disabled={uploadingResume} onClick={() => onUploadResume(run.id)}>
            {uploadingResume ? 'Uploading…' : 'Auto-upload resume'}
          </Button>
        )}
        {canUploadResume && (
          <Button
            type="button" variant="ghost" disabled={pickingResume}
            title="Opens a real file picker on this Mac -- the automated tab can never show one itself"
            onClick={() => onPickUploadResume(run.id)}
          >
            {pickingResume ? 'Waiting for your file pick…' : 'Choose file to upload…'}
          </Button>
        )}
        {!isFinished && (
          <Button type="button" variant="ghost" disabled={stopping} onClick={() => onStop(run.id)}>Stop this task</Button>
        )}
      </div>
    </Section>
  );
}

// A queued job has no browser yet -- nothing to show live, just what it's waiting for.
function QueuedRow({ run, position, onRemove, removing }) {
  return (
    <div className="feature-row">
      <span>
        <strong>{jobLabel({ url: run.job_url, title: run.job_title, company: run.company })}</strong>
        <span className="muted"> · queued {formatRunDate(run.started_at)}{position > 1 ? ` · #${position} in line` : ''}</span>
      </span>
      <Button type="button" variant="ghost" disabled={removing} onClick={() => onRemove(run.id)}>
        {removing ? 'Removing…' : 'Remove from queue'}
      </Button>
    </div>
  );
}

export function DashboardPage() {
  const { customers, isAdmin } = useProfile();
  const [queued, setQueued] = useState([]);
  const [active, setActive] = useState([]);
  const [closed, setClosed] = useState([]);
  const [message, setMessage] = useState('');
  const [stoppingId, setStoppingId] = useState(null);
  const [pausingId, setPausingId] = useState(null);
  const [continuingId, setContinuingId] = useState(null);
  const [uploadingResumeId, setUploadingResumeId] = useState(null);
  const [focusingId, setFocusingId] = useState(null);
  const [capturingScreenshotId, setCapturingScreenshotId] = useState(null);
  const [pickingResumeId, setPickingResumeId] = useState(null);
  const [markingSubmittedId, setMarkingSubmittedId] = useState(null);
  // Keyed by run id so the path stays visible on that specific job's row after a
  // successful manual upload, rather than fading away with the rest of the page's
  // transient status `message`.
  const [uploadedResumePaths, setUploadedResumePaths] = useState({});
  const [screenshotResults, setScreenshotResults] = useState({});
  const [pickedResumeResults, setPickedResumeResults] = useState({});

  // Tabs are scoped to this page only -- switching tabs here does not change the
  // app-wide "selected customer" used elsewhere, since several tabs' live runs may
  // need to be open side by side.
  const [openEmails, setOpenEmails] = useState([]);
  const [activeEmail, setActiveEmail] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  // Emails already offered a tab, whether still open or closed by the admin since --
  // never force a closed tab back open, but always add one the first time someone appears.
  const seenEmailsRef = useRef(new Set());

  async function load() {
    try {
      const data = await api.get('/api/apply-runs/dashboard');
      setQueued(data.queued || []);
      setActive(data.active || []);
      setClosed(data.closed || []);
    } catch (err) {
      setMessage(err.message);
    }
  }

  useEffect(() => {
    let cancelled = false;
    let timer;
    async function poll() {
      await load();
      if (!cancelled) timer = setTimeout(poll, 5000);
    }
    poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, []);

  // Open a tab the first time a customer has any run (queued, active, or closed) -- on
  // first load this seeds every tab at once; later, it catches a brand-new customer's
  // first run while the page is already open, without reopening a tab the admin closed.
  useEffect(() => {
    const emails = [...new Set([...queued, ...active, ...closed].map((run) => run.email))];
    const fresh = emails.filter((email) => !seenEmailsRef.current.has(email));
    if (!fresh.length) return;
    fresh.forEach((email) => seenEmailsRef.current.add(email));
    setOpenEmails((previous) => [...previous, ...fresh.filter((email) => !previous.includes(email))]);
    setActiveEmail((current) => current || fresh[0] || '');
  }, [queued, active, closed]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    function closeMenu(event) {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false);
    }
    document.addEventListener('pointerdown', closeMenu);
    return () => document.removeEventListener('pointerdown', closeMenu);
  }, [menuOpen]);

  const visibleTabs = openEmails.filter((address) => customers.some((person) => person.email === address));

  function openTab(address) {
    setOpenEmails((previous) => previous.includes(address) ? previous : [...previous, address]);
    setActiveEmail(address);
    setMenuOpen(false);
  }

  function closeTab(address) {
    if (visibleTabs.length === 1) return;
    const index = visibleTabs.indexOf(address);
    const remaining = visibleTabs.filter((item) => item !== address);
    setOpenEmails((previous) => previous.filter((item) => item !== address));
    if (activeEmail === address) setActiveEmail(remaining[Math.min(index, remaining.length - 1)]);
  }

  async function stopRun(id) {
    setStoppingId(id);
    try {
      await api.post(`/api/apply-runs/${id}/stop`, {});
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setStoppingId(null);
    }
  }

  async function pauseRun(id) {
    setPausingId(id);
    try {
      await api.post(`/api/apply-runs/${id}/pause`, {});
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setPausingId(null);
    }
  }

  async function continueRun(id) {
    setContinuingId(id);
    try {
      await api.post(`/api/apply-runs/${id}/continue`, {});
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setContinuingId(null);
    }
  }

  // Selects (and brings to the front of) the exact Chrome tab this run is on, inside
  // that customer's own shared automation window -- NOT a separate, newly-opened window.
  async function focusRun(id) {
    setFocusingId(id);
    setMessage('');
    try {
      await api.post(`/api/apply-runs/${id}/focus`, {});
    } catch (err) {
      setMessage(err.message);
    } finally {
      setFocusingId(null);
    }
  }

  async function uploadResume(id) {
    setUploadingResumeId(id);
    setMessage('');
    try {
      const result = await api.post(`/api/apply-runs/${id}/upload-resume`, {});
      setUploadedResumePaths((previous) => ({ ...previous, [id]: result.resumePath }));
      setMessage('Resume uploaded.');
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setUploadingResumeId(null);
    }
  }

  // The automated tab can never show a real OS file dialog (Playwright intercepts every
  // file chooser on it for its whole life) -- this opens one somewhere else entirely, a
  // native macOS picker on this same Mac, so the admin can hand-pick a different file than
  // whatever "Auto-upload resume" would have used. The request stays open for as long as
  // the picker is, since it's a deliberate, user-paced action, not a quick background call.
  async function pickUploadResume(id) {
    setPickingResumeId(id);
    setMessage('');
    try {
      const result = await api.post(`/api/apply-runs/${id}/pick-upload-resume`, {});
      setPickedResumeResults((previous) => ({ ...previous, [id]: `Resume uploaded from: ${result.resumePath}` }));
      setMessage('Resume uploaded.');
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setPickingResumeId(null);
    }
  }

  // Captures the tab right now instead of waiting for the next ~10s background tick --
  // most useful right after submitting by hand, so proof of the actual confirmation page
  // gets saved rather than whatever the last automatic capture happened to catch. If the
  // page reads as a real submission confirmation for this job, the backend keeps this
  // screenshot permanently in that job's own CompanyApply folder.
  async function captureScreenshot(id) {
    setCapturingScreenshotId(id);
    setMessage('');
    try {
      const result = await api.post(`/api/apply-runs/${id}/capture-screenshot`, {});
      setScreenshotResults((previous) => ({
        ...previous,
        [id]: result.confirmed ? 'Submission confirmed -- screenshot saved to the job\'s CompanyApply folder.' : 'Screenshot captured.',
      }));
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCapturingScreenshotId(null);
    }
  }

  // A direct human assertion, not an inference -- unlike captureScreenshot, this never asks
  // the automatic text/vision check whether the page looks submitted; the admin already
  // knows for a fact it is. Still saves a real screenshot of the current page as proof and
  // moves the job out of "Currently applying" into "Previously applied".
  async function markSubmitted(id) {
    setMarkingSubmittedId(id);
    setMessage('');
    try {
      await api.post(`/api/apply-runs/${id}/mark-submitted`, {});
      setMessage('Marked as submitted.');
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setMarkingSubmittedId(null);
    }
  }

  const queuedForTab = queued.filter((run) => run.email === activeEmail);
  const activeForTab = active.filter((run) => run.email === activeEmail);
  const closedForTab = closed.filter((run) => run.email === activeEmail);
  const groupedActive = STATUS_GROUPS.map((group) => ({
    ...group,
    runs: activeForTab.filter((run) => groupKeyForStatus(run.status) === group.key),
  })).filter((group) => group.runs.length);

  return (
    <>
      <PageHeader title="Dashboard" />
      <p className="muted home-lead">Every application task, one tab per customer. Click a job row to watch its live status.</p>

      <div className="gmail-tab-strip" aria-label="Open customer dashboards">
        <div className="gmail-tab-scroll" role="tablist" aria-label="Customers">
          {visibleTabs.map((address) => {
            const person = customers.find((row) => row.email === address);
            return (
              <div className={`gmail-tab ${address === activeEmail ? 'is-active' : ''}`} key={address}>
                <button type="button" role="tab" aria-selected={address === activeEmail} className="gmail-tab-select" onClick={() => openTab(address)} title={address}>
                  <span className="gmail-tab-name">{person?.name || address}</span>
                </button>
                {visibleTabs.length > 1 ? <button type="button" className="gmail-tab-close" aria-label={`Close ${person?.name || address} tab`} onClick={() => closeTab(address)}>×</button> : null}
              </div>
            );
          })}
        </div>
        {isAdmin ? (
          <div className="gmail-tab-add" ref={menuRef}>
            <button type="button" className="gmail-tab-plus" aria-label="Add a customer tab" aria-expanded={menuOpen} onClick={() => setMenuOpen((previous) => !previous)} title="Add a customer tab">+</button>
            {menuOpen ? (
              <div className="gmail-tab-menu">
                <strong>Add a customer tab</strong>
                <div className="gmail-tab-options">
                  {customers.filter((person) => !visibleTabs.includes(person.email)).length ? customers.filter((person) => !visibleTabs.includes(person.email)).map((person) => (
                    <button type="button" key={person.email} onClick={() => openTab(person.email)}>
                      <span>{person.name || person.email}</span><small>{person.email}</small>
                    </button>
                  )) : <p className="muted">All customers are already open.</p>}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {message ? <p className="muted">{message}</p> : null}

      {activeEmail ? (
        <>
          {queuedForTab.length > 0 && (
            <Card title={`Queued (${queuedForTab.length})`}>
              <p className="muted">Starts automatically, one at a time, once the current job is ready for review.</p>
              {queuedForTab.map((run) => (
                <QueuedRow key={run.id} run={run} position={queuedForTab.indexOf(run) + 1} onRemove={stopRun} removing={stoppingId === run.id} />
              ))}
            </Card>
          )}
          <Card title={`Currently applying (${activeForTab.length})`}>
            {groupedActive.length ? groupedActive.map((group) => (
              <details key={group.key} className="disclosure" open style={{ marginBottom: 12, fontSize: 'inherit' }}>
                <summary style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>{group.title} ({group.runs.length})</span>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={focusingId === group.runs[0].id}
                    onClick={(event) => { event.preventDefault(); focusRun(group.runs[0].id); }}
                  >
                    {focusingId === group.runs[0].id ? 'Opening…' : 'Open in Chrome'}
                  </Button>
                </summary>
                <div className="disclosure-body">
                  {/* Opens the shared window on the first job in this group -- there's no
                      way to show several tabs onscreen at once (see chat: Chrome tab
                      groups aren't something our automation tool can create), so from
                      there, each row below has its own "Open in Chrome" to step through
                      the rest of this group one at a time. */}
                  {group.runs.map((run) => (
                    <RunRow
                      key={run.id}
                      run={run}
                      onStop={stopRun}
                      stopping={stoppingId === run.id}
                      onPause={pauseRun}
                      pausing={pausingId === run.id}
                      onContinue={continueRun}
                      continuing={continuingId === run.id}
                      onUploadResume={uploadResume}
                      uploadingResume={uploadingResumeId === run.id}
                      uploadedResumePath={uploadedResumePaths[run.id]}
                      onFocus={focusRun}
                      focusing={focusingId === run.id}
                      onCaptureScreenshot={captureScreenshot}
                      capturingScreenshot={capturingScreenshotId === run.id}
                      screenshotResult={screenshotResults[run.id]}
                      onPickUploadResume={pickUploadResume}
                      pickingResume={pickingResumeId === run.id}
                      pickedResumeResult={pickedResumeResults[run.id]}
                      onMarkSubmitted={markSubmitted}
                      markingSubmitted={markingSubmittedId === run.id}
                    />
                  ))}
                </div>
              </details>
            )) : <p className="muted">No application tasks running right now for this customer.</p>}
          </Card>

          <Card title={`Previously applied (${closedForTab.length})`}>
            {closedForTab.length ? closedForTab.map((run) => (
              <RunRow key={run.id} run={run} onStop={stopRun} stopping={stoppingId === run.id} />
            )) : <p className="muted">Nothing stopped yet for this customer.</p>}
          </Card>
        </>
      ) : (
        <Card title="No customer tabs open">
          <p className="muted">Use + above to add a customer and see their application tasks.</p>
        </Card>
      )}
    </>
  );
}
