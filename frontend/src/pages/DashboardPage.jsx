import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { Section } from '../components/ui/Section';
import { StageOneMonitor } from '../components/StageOneMonitor';
import { AgentRunPanel } from '../components/AgentRunPanel';
import { atsFromUrl, atsLabel } from '../lib/atsDetect';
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
  // Shown for every non-finished job regardless of whether batch_session/tab_index look
  // populated right now -- the backend already refuses cleanly ("This task has no open
  // browser tab...") when there's truly nothing to act on, so hiding the button ahead of
  // time only cost a job stuck in a bad state (like a stale/conflicting Chrome session)
  // the one set of controls that might actually unstick it.
  const canUploadResume = !isStage1 && !isFinished;
  const canFocus = !isFinished;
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
  const titleText = company && !title.includes(company) ? `${title} · ${company}` : title;
  const ats = atsLabel(run.job_url);
  return (
    <Section
      title={<span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
        <span>{titleText}</span>
        {ats && (
          // Lets an admin tell at a glance, without expanding the row, which ATS this job
          // is on -- Lever gets the red "disconnected" tone since those are routed to
          // fully-manual (see leverManualOnlyMessage) and need opening by hand in the
          // admin's OWN ordinary browser, not this app's automation Chrome window; every
          // other platform is just informational, so it gets the neutral default tone.
          <Badge tone={ats === 'Lever' ? 'disconnected' : undefined}>{ats}</Badge>
        )}
        {run.job_url && (
          // Opens the raw job posting in the user's own ordinary browser tab -- not this
          // app's automation-controlled Chrome window -- so a job that needs manual
          // completion (Lever, or anything else) is one click away without hunting for the
          // link buried in the error text below. stopPropagation keeps the click from also
          // toggling this row's own open/closed disclosure, since <summary> treats any
          // click inside it as a toggle by default.
          <a
            href={run.job_url} target="_blank" rel="noreferrer"
            className="muted" style={{ fontSize: 13 }}
            onClick={(event) => event.stopPropagation()}
          >
            Open job link ↗
          </a>
        )}
      </span>}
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
  const ats = atsLabel(run.job_url);
  return (
    <div className="feature-row">
      <span>
        <strong>{jobLabel({ url: run.job_url, title: run.job_title, company: run.company })}</strong>
        {ats && <Badge tone={ats === 'Lever' ? 'disconnected' : undefined} style={{ marginLeft: 8 }}>{ats}</Badge>}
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
  const [closingChrome, setClosingChrome] = useState(false);
  const [capturingAll, setCapturingAll] = useState(false);
  const [pausingAll, setPausingAll] = useState(false);
  const [jobSearch, setJobSearch] = useState('');
  const [clearingFailed, setClearingFailed] = useState(false);
  const [clearingDashboard, setClearingDashboard] = useState(false);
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

  // The stuck-profile fix for "This customer Chrome session is already open": every job
  // for this customer shares ONE Chrome window, and if it's been left open too long (or
  // orphaned by a backend restart), every new launch attempt fails the same way, each
  // recording its own never-really-launched batch_session -- there's no single "Open in
  // Chrome" or "Stop this task" button scoped to just one job that can fix that, since by
  // then no run row even points at the one real stuck session anymore. This force-closes
  // whatever's actually running for this customer's dedicated profile, directly, so the
  // next attempt gets a genuinely fresh window.
  async function closeCustomerChrome() {
    if (!activeEmail) return;
    setClosingChrome(true);
    setMessage('');
    try {
      await api.post('/api/apply-runs/close-chrome', { email: activeEmail });
      setMessage('Chrome profile closed. Trigger bot or start a new job to open a fresh window.');
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setClosingChrome(false);
    }
  }

  // "Capture screenshots": one click to force-capture every open tab in this customer's
  // shared Chrome window at once, instead of opening each job's own row and clicking
  // "Capture screenshot" individually. Built for Reports -- its evidence pack is only as
  // complete as whichever jobs actually have a saved proof screenshot, and until now that
  // only ever happened automatically (the background poll) or one job at a time.
  async function captureAllScreenshots() {
    if (!activeEmail) return;
    setCapturingAll(true);
    setMessage('');
    try {
      const result = await api.post('/api/apply-runs/capture-all-screenshots', { email: activeEmail });
      setMessage(`Captured ${result.captured} of ${result.total} open tab${result.total === 1 ? '' : 's'}${result.confirmed ? ` (${result.confirmed} confirmed submitted)` : ''}.`);
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCapturingAll(false);
    }
  }

  // Removes Failed jobs for this customer outright, not just from view -- for the
  // specific case where a stuck Chrome window (see closeCustomerChrome above) cascaded
  // through an entire queued backlog, marking dozens of jobs 'error' within seconds for a
  // reason that had nothing to do with any of them individually. Deliberately leaves
  // "Previously applied" (stopped/submitted) alone -- that's a real record of what
  // happened, not clutter from a bug.
  async function clearFailed() {
    if (!activeEmail) return;
    setClearingFailed(true);
    setMessage('');
    try {
      const result = await api.post('/api/apply-runs/clear-failed', { email: activeEmail });
      setMessage(`Removed ${result.removed} failed job${result.removed === 1 ? '' : 's'}.`);
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setClearingFailed(false);
    }
  }

  // "Clear all": empties every list on the Dashboard for this customer -- Currently
  // applying, Queued, and Previously applied alike -- in one click, once an admin is done
  // reviewing a batch. Hides rather than deletes (see clearDashboardForEmail): queued/active
  // jobs keep running in the background exactly as before, and Reports' daily submission
  // counts still see every submitted job -- only the Dashboard's own view of them changes.
  async function clearDashboard() {
    if (!activeEmail) return;
    if (!window.confirm('Clear every job application from the Dashboard for this customer? They keep running in the background and still count in Reports -- this only clears this view.')) return;
    setClearingDashboard(true);
    setMessage('');
    try {
      const result = await api.post('/api/apply-runs/clear-dashboard', { email: activeEmail });
      setMessage(`Cleared ${result.cleared} job${result.cleared === 1 ? '' : 's'} from the Dashboard.`);
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setClearingDashboard(false);
    }
  }

  // "Pause bot": one click freezes every currently-active job for this customer at once,
  // instead of opening each job's own row and clicking "Pause task" individually. Built
  // for handing the whole shared browser over to a human -- every tab stays open exactly
  // as the bot left it, so they can work through the missing fields and submit manually.
  async function pauseAllActive() {
    if (!activeEmail) return;
    setPausingAll(true);
    setMessage('');
    try {
      const result = await api.post('/api/apply-runs/pause-all', { email: activeEmail });
      setMessage(`Paused ${result.paused} active job${result.paused === 1 ? '' : 's'}.`);
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setPausingAll(false);
    }
  }

  // Matches on company name (whatever derivedCompany resolves it to, same string every
  // other row label already shows) or ATS platform (the same ids atsFromUrl already
  // derives for the Workday-vs-everything-else branching above) -- a plain substring
  // match against either, so "lever" surfaces every Lever job at once and "notion"
  // surfaces every Notion job at once, not a single best guess.
  const jobSearchQuery = jobSearch.trim().toLowerCase();
  function matchesJobSearch(run) {
    if (!jobSearchQuery) return true;
    const company = derivedCompany({ url: run.job_url, company: run.company }).toLowerCase();
    const ats = atsFromUrl(run.job_url).toLowerCase();
    return company.includes(jobSearchQuery) || ats.includes(jobSearchQuery);
  }

  const queuedForTab = queued.filter((run) => run.email === activeEmail && matchesJobSearch(run));
  const activeForTab = active.filter((run) => run.email === activeEmail && matchesJobSearch(run));
  const closedForTab = closed.filter((run) => run.email === activeEmail && matchesJobSearch(run));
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
        {isAdmin && activeEmail ? (
          <Button
            type="button"
            variant="ghost"
            disabled={pausingAll}
            title="Pauses every currently-active job for this customer at once -- each tab stays open exactly as-is so you can fill in the missing fields and submit manually"
            onClick={pauseAllActive}
          >
            {pausingAll ? 'Pausing…' : 'Pause bot'}
          </Button>
        ) : null}
        {isAdmin && activeEmail ? (
          <Button
            type="button"
            variant="ghost"
            disabled={capturingAll}
            title="Force-captures every open tab in this customer's Chrome window right now -- evidence screenshots for Reports, without opening each job's own row"
            onClick={captureAllScreenshots}
          >
            {capturingAll ? 'Capturing…' : 'Capture screenshots'}
          </Button>
        ) : null}
        {isAdmin && activeEmail ? (
          <Button
            type="button"
            variant="ghost"
            disabled={closingChrome}
            title="Force-closes this customer's Chrome automation window -- use this when jobs are failing with 'This customer Chrome session is already open'"
            onClick={closeCustomerChrome}
          >
            {closingChrome ? 'Closing…' : 'Close Chrome profile'}
          </Button>
        ) : null}
        {isAdmin && activeEmail ? (
          <Button
            type="button"
            variant="ghost"
            disabled={clearingDashboard}
            title="Clears every job application from the Dashboard for this customer -- Currently applying, Queued, and Previously applied alike. They keep running in the background and still count in Reports; this only clears this view."
            onClick={clearDashboard}
          >
            {clearingDashboard ? 'Clearing…' : 'Clear all'}
          </Button>
        ) : null}
      </div>

      {activeEmail ? (
        <div className="job-search">
          <span className="job-search-icon" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="text"
            value={jobSearch}
            onChange={(event) => setJobSearch(event.target.value)}
            placeholder="Search by company or ATS (e.g. lever, greenhouse, Notion)…"
            aria-label="Search jobs by company or ATS"
          />
        </div>
      ) : null}

      {message ? <p className="muted">{message}</p> : null}

      {activeEmail ? (
        <>
          <AgentRunPanel profileEmail={activeEmail} isAdmin={isAdmin} />
          <Card title={`Currently applying (${activeForTab.length})`}>
            {groupedActive.length ? groupedActive.map((group) => (
              <details key={group.key} className="disclosure" open style={{ marginBottom: 12, fontSize: 'inherit' }}>
                <summary style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>{group.title} ({group.runs.length})</span>
                  <span style={{ display: 'inline-flex', gap: 8 }}>
                    {group.key === 'failed' && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={clearingFailed}
                        title="Removes every Failed job for this customer -- use this to clear out jobs that failed for a shared reason (like a stuck Chrome window), not a per-job problem"
                        onClick={(event) => { event.preventDefault(); clearFailed(); }}
                      >
                        {clearingFailed ? 'Clearing…' : 'Clear failed jobs'}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={focusingId === group.runs[0].id}
                      onClick={(event) => { event.preventDefault(); focusRun(group.runs[0].id); }}
                    >
                      {focusingId === group.runs[0].id ? 'Opening…' : 'Open in Chrome'}
                    </Button>
                  </span>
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

          {queuedForTab.length > 0 && (
            <Card title={`Queued (${queuedForTab.length})`}>
              <p className="muted">Starts automatically, one at a time, once the current job is ready for review.</p>
              {queuedForTab.map((run) => (
                <QueuedRow key={run.id} run={run} position={queuedForTab.indexOf(run) + 1} onRemove={stopRun} removing={stoppingId === run.id} />
              ))}
            </Card>
          )}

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
