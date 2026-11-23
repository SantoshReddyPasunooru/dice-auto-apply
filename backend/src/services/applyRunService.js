import { rememberApplicationProofTab, applicationProofTab } from './applicationSubmissionProof.js';
import { hasStageActionForEmail } from './stageOneActions.js';
import {cancelAgentDecisions} from './applicationDecisionStore.js';
import { cancelBrowserCommands } from './browserOwnership.js';
import { requireCompleteProfile } from './strictProfileReadiness.js';
import { isWorkdayJob } from './atsRouting.js';
import { startAutomaticApplication } from './automaticApplicationService.js';
import { startStageOne, stageOneReadiness } from './stageOneService.js';
import { stageWorkers, stageMonitorWorkers } from './stageOneService.js';
import { ensureRunScreenshotMonitor, runScreenshotWorkers, captureRunScreenshot } from './runScreenshotMonitor.js';
import { verifyCustomerSignin } from './chromeSigninService.js';
import { fork, execFile } from 'node:child_process';
import path from 'node:path';
import { answersFor, questionKey, listAnswers } from '../models/applicationAnswerModel.js';
import * as applyRunModel from '../models/applyRunModel.js';
import * as customerCredentialModel from '../models/customerCredentialModel.js';
import { getJobDescription } from '../models/jobDescriptionModel.js';
import * as jobFieldModel from '../models/jobFieldModel.js';
import * as jobLinkModel from '../models/jobLinkModel.js';
import { latestPreparedJob } from '../models/jobResumePrepModel.js';
import { scoreForCustomer, optimizeResume } from './resumeOptimizeService.js';
import fs from 'node:fs';
import { isAdminEmail } from './authService.js';
import { detectPageType, extractDomain, fillLoginForm, fillSignupForm, generatePassword } from './credentialAuthService.js';
import { publicQuestions } from './jobFieldReader.js';
import { fillFromPlaybook, findAttachButton, parsePlaybookAnswers, probeComboboxOptions, runCli, scanDomRequiredFields, scanEmptyRequiredFields, waitForForm } from './playbookFill.js';
import { proposeGapAnswers } from './jobAnswerFill.js';
import { chatOllama } from './ollamaChat.js';
import { openHeaded, parseTabList } from './playwrightCli.js';
import { bindQuestions, playbookFromQuestions, remainingRequired, valuesByLabel } from './formQuestions.js';
import { normalizeJobUrl } from './jobLinkService.js';
import { listCustomers } from './profileService.js';
import { profileFlags, prepareCustomerChrome } from './chromeProfileService.js';
import { enterApplicationTrace, timingSummary, beginTiming, timed } from './applicationPerformance.js';
import { safeEmail } from '../lib/files.js';

function requireAdmin(user) {
  if (user?.role !== 'admin') {
    const error = new Error('Only an admin can start apply');
    error.status = 403;
    throw error;
  }
}

function requireSavedJob(rawUrl) {
  const url = normalizeJobUrl(rawUrl);
  const job = url ? jobLinkModel.getJobLink(url) : null;
  if (!job) {
    const error = new Error('Pick a job first');
    error.status = 400;
    throw error;
  }
  return job;
}

export async function startRuns(user, { url, emails } = {}) {
  requireAdmin(user);
  const job = requireSavedJob(url);
  if (isWorkdayJob(job.url)) {
    const selected = [...new Set((emails || []).map((email) => String(email).trim().toLowerCase()).filter(Boolean))];
    if (!selected.length) throw Object.assign(new Error('Pick at least one customer.'), { status: 400 });
    const customers = listCustomers();
    const readinessByEmail = new Map(selected.map((email) => [email, stageOneReadiness(user, email, job.url)]));
    for (const [email, readiness] of readinessByEmail) {
      if (!readiness.profileReady || !readiness.chromeReady || !readiness.passwordReady) throw Object.assign(new Error(`${email}: ${readiness.nextAction}`), { status: 400 });
    }
    const posting = getJobDescription(job.url);
    const jobTitle = posting?.title || job.title || '';
    const results = selected.map((email) => {
      // Already applying somewhere for this customer -- queue this job instead of
      // rejecting the whole batch. It starts automatically once they're free.
      if (readinessByEmail.get(email).running || hasQueuedRun(email) || profileBrowserInUse(email)) {
        const person = customers.find((p) => p.email === email);
        return applyRunModel.insertQueuedRun({ job_url: job.url, job_title: jobTitle, company: job.company || '', email, name: person?.name || email });
      }
      return startStageOne(user, { email, url: job.url });
    });
    return { runs: results, stage: 'employer_signin' };
  }
  // [] here covers both "gated behind a login/signup wall" and "the pre-read
  // timed out without finding the form" -- either way there's nothing
  // job-specific to validate against up front. executeLaunchRun re-reads the
  // live page before filling, so this isn't a dead end.
  const savedFields = jobFieldModel.getJobFields(job.url);
  const questions = Array.isArray(savedFields) ? savedFields : [];
  const customers = listCustomers();
  const byEmail = new Map(customers.map((p) => [p.email, p]));
  const requested = [...new Set(
    (emails || []).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean),
  )];
  const posting = getJobDescription(job.url);
  const jobTitle = posting?.title || job.title || '';

  // Shared Chrome window session for customers without a Chrome profile assigned.
  const sharedBatchSession = `apply-${Date.now()}`;

  // Validate the whole batch before inserting any run or opening any browser.
  // Being busy with another job is not a validation failure here -- it queues instead,
  // handled per-customer below.
  for (const email of requested) {
    const person = byEmail.get(email);
    if (!person || isAdminEmail(email)) {
      const error = new Error(`Select a valid customer: ${email}`);
      error.status = 400;
      throw error;
    }
    profileFlags(person.chrome_profile, person.email);
    requireCompleteProfile(person);
  }
  const pending = [];
  const queued = [];
  for (const email of requested) {
    if (isAdminEmail(email)) {
      const error = new Error('Admins do not apply. Pick a customer.');
      error.status = 400;
      throw error;
    }
    const person = byEmail.get(email);
    if (!person) {
      const error = new Error(`Customer ${email} is not in the list`);
      error.status = 400;
      throw error;
    }
    requireCompleteProfile(person);
    profileFlags(person.chrome_profile, person.email);

    // Already applying somewhere for this customer -- queue this job instead of
    // starting a second browser for them. It starts automatically once they're free.
    if (applyRunModel.hasBusyRunForEmail(email) || hasQueuedRun(email) || profileBrowserInUse(email) || applyRunModel.reusableRunForEmail(email)) {
      queued.push(applyRunModel.insertQueuedRun({
        job_url: job.url,
        job_title: jobTitle,
        company: job.company || '',
        email,
        name: person.name || email,
      }));
      continue;
    }

    // Customers with a Chrome profile get their own per-customer session;
    // customers without one share the batch session (Phase 1.5 behaviour).
    const customerBatchSession = person.chrome_profile
      ? `apply-${Date.now()}-${safeEmail(email)}`
      : sharedBatchSession;
    const run = applyRunModel.insertRun({
      job_url: job.url,
      job_title: jobTitle,
      company: job.company || '',
      email,
      name: person.name || email,
      batch_session: customerBatchSession,
    });
    pending.push({ run, person, customerBatchSession });
  }

  // Launch shared-session customers as before (one shared Chrome window, one tab each).
  const sharedPending = pending.filter((p) => !p.person.chrome_profile);
  for (let i = 0; i < sharedPending.length; i++) {
    const { run, person } = sharedPending[i];
    launchRun(run, job, person, questions, { batchSession: sharedBatchSession, isFirst: i === 0 }).catch(() => {});
    ensureRunScreenshotMonitor(run.id);
  }

  // Launch profile customers — each in their own Chrome window using their assigned profile.
  const profilePending = pending.filter((p) => p.person.chrome_profile);
  for (const { run, person, customerBatchSession } of profilePending) {
    requireCompleteProfile(person);
    const flags = profileFlags(person.chrome_profile, person.email);
    launchRun(run, job, person, questions, {
      batchSession: customerBatchSession,
      isFirst: true,
      chromeProfileFlags: flags,
    }).catch(() => {});
    ensureRunScreenshotMonitor(run.id);
  }

  return { runs: [...pending.map((p) => p.run), ...queued] };
}

const MAX_FILL_PASSES = 1;

function sleep(ms) {
  const finishTiming = beginTiming('fill.sleep');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  finishTiming('ok');
}

function normalizeLabel(label) {
  return String(label || '').replace(/[*:?\s]+/g, ' ').trim().toLowerCase();
}

// Prefer the resume tailored for THIS job (via Optimize resume) over the customer's
// generic default, the same way the Workday flow's own resume selection already does --
// falls back to the default whenever nothing's been optimized for this job yet, or the
// optimized file was since moved/deleted.
function resumePathFor(job, person) {
  const prepared = latestPreparedJob(job.url, person.email);
  if (prepared?.resume_path && fs.existsSync(prepared.resume_path)) return prepared.resume_path;
  return person.default_resume || person.resume_path || '';
}

// Parse a playbook into a Map<normalizedLabel, value> for timing-miss classification.
export function buildAnswerMap(playbookText) {
  const map = new Map();
  for (const entry of parsePlaybookAnswers(playbookText)) {
    if (entry.value) map.set(normalizeLabel(entry.label), entry.value);
  }
  return map;
}

// Build a minimal playbook string from a Map<label, value> for retry passes.
export function buildRetryPlaybook(retryAnswers, job) {
  const lines = [
    `# Apply: ${job.job_title || ''} at ${job.company || ''}`,
    '',
    `1. Open the URL - ${job.job_url || ''}`,
    '2. Scroll to the application form',
    '3. Fill these details',
  ];
  for (const [label, value] of retryAnswers) {
    if (value) lines.push(`${label} - ${value}`);
  }
  lines.push('4. Submit the application and save the screenshot', '');
  return lines.join('\n');
}

// ============================================================
// Confirmed live (Nimble Way/Comeet, Clera/Ashby, Dayforce -- a different new-ATS surprise
// every time): the gap-filling LLM call only ever sees a TEXT description of each field
// (label/role/options) -- it has never been able to actually look at the page. That's
// exactly where a brand-new ATS's odd layout, duplicate-looking labels, or a custom widget
// that doesn't map cleanly to a role/option list trips it up -- text alone can't disambiguate
// what a human would resolve at a glance. Only taken when there's something to actually ask
// the LLM (gap fields exist) and a vision model is configured, so the common case -- a form
// that fills cleanly from text matching alone -- pays nothing extra.
function captureFillLoopScreenshot(run, session, tabIndex) {
  try {
    run([`-s=${session}`, 'tab-select', String(tabIndex)]);
    const result = run([`-s=${session}`, 'run-code', `async page => {
      const image = await page.screenshot({ type: 'png', scale: 'css', animations: 'disabled', mask: [page.locator('input,textarea,[contenteditable="true"]')], timeout: 5000 });
      return { image: image.toString('base64') };
    }`], { timeoutMs: 10000 });
    const payload = JSON.parse(String(result?.stdout || '').match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1] || '{}');
    return payload.image || null;
  } catch {
    return null;
  }
}

// ============================================================
// runFillLoop — shared by launchRun and resumeRun
// run    = runCli function
// session = batch session string
// person  = customer profile object
// playbook = filled playbook string
// runId   = apply_runs.id (used to read tab_index and update status)
// ============================================================
async function runFillLoop(run, session, person, playbook, runId) {
  const runRecord = applyRunModel.getRunById(runId);
  const tabIndex = runRecord.tab_index;
  const jobForPlaybook = {
    job_url: runRecord.job_url,
    job_title: runRecord.job_title || '',
    company: runRecord.company || '',
  };

  const storedAnswers = buildAnswerMap(playbook);
  let retryAnswers = new Map();
  let passCount = 0;
  let leftoverLabels = [];
  let scanSnapshot = null;
  // How many times each label has been retried with its existing stored answer and still
  // come back empty/mismatched. One retry covers a genuine timing fluke (the control hadn't
  // rendered yet); a second miss on the SAME stored value means that value itself doesn't
  // stick on this job's actual form (e.g. an answer cached from a different company's
  // differently-worded options) -- looping it again would just burn through every remaining
  // pass. From then on it's treated as a gap instead, so the LLM proposes a fresh answer
  // grounded in this pass's live options and the customer's full profile, rather than the
  // same stale value being retried blindly forever.
  const staleRetryCounts = new Map();
  // Cache of live-probed option lists per label, so a field that needs probing isn't
  // reopened and re-read on every single pass -- its real options don't change.
  const probedOptionsByLabel = new Map();

  for (let pass = 0; pass < MAX_FILL_PASSES; pass++) {
    passCount = pass + 1;
    const passTiming = beginTiming('fill.pass');

    // Always select this customer's tab before each fill and scan.
    run([`-s=${session}`, 'tab-select', String(tabIndex)]);

    // Pass 1: full playbook (fresh snapshot via waitForForm).
    // Passes 2+: targeted retry playbook using the snapshot from the previous scan so
    // that controls scrolled out of the viewport by probeSubmit's Submit click are still
    // reachable (the scan snapshot captured the full form including those controls).
    if (pass === 0) {
      fillFromPlaybook({ session, playbook });
    } else if (retryAnswers.size > 0) {
      fillFromPlaybook({ session, playbook: buildRetryPlaybook(retryAnswers, jobForPlaybook),  });
    }

    // Wait for the form to settle before re-scanning. A fixed wait isn't enough after a
    // resume upload specifically -- some ATS sites show a brief "processing your resume"
    // placeholder view while they parse the file server-side, which can still be on
    // screen at a fixed 1.5s mark (confirmed live: a 133-char snapshot where the real
    // form is normally 30,000+). waitForForm already retries until real form controls are
    // back, up to ~3.6s, instead of trusting whatever's on screen at one fixed instant.
    sleep(1500);

    // Re-select tab before scanning (another launchRun may have switched tabs during an await).
    run([`-s=${session}`, 'tab-select', String(tabIndex)]);
    waitForForm(run, session);

    // Snapshot-based scan: probeSubmit triggers validation then reads the accessibility tree.
    const { required: snapEmpty, all: snapFields, snapshot } = scanEmptyRequiredFields(run, session);
    scanSnapshot = snapshot;

    // DOM eval scan: queries the full document for 'This field is required.' messages —
    // completely viewport-independent, catches fields the snapshot may miss after the
    // probeSubmit scroll. Also gives us field-type info (react-select vs text).
    const domFields = scanDomRequiredFields(run, session);
    const domLabels = domFields.map((f) => f.label);

    // Merge: union of both scans so neither source is a single point of failure.
    if (!/(?:textbox|combobox|checkbox) "/.test(snapshot || '')) {
      throw new Error('Could not verify the application form. The browser may be showing an error or login page; review the customer Chrome window.');
    }
    const actualValues = valuesByLabel(snapshot);
    const mismatches = parsePlaybookAnswers(playbook).filter((answer) => {
      if (answer.attach || ['check', 'uncheck'].includes(answer.action)) return false;
      const actual = Object.entries(actualValues).find(([label]) => normalizeLabel(label) === normalizeLabel(answer.label))?.[1];
      return actual && String(actual).trim().toLowerCase() !== String(answer.value).trim().toLowerCase();
    }).map((answer) => answer.label);
    const stillEmpty = [...new Set([...snapEmpty, ...domLabels, ...mismatches])];

    console.log(`[fill-loop] run=${runId} pass ${passCount} scan: snap=[${snapEmpty.join(', ')}] dom=[${domLabels.join(', ')}]`);

    if (!stillEmpty.length) {
      leftoverLabels = [];
      passTiming('ok');
      break;
    }

    // Classify remaining fields -- always, even on the last pass. The LLM should get at
    // least one chance to propose an answer before this run is handed to a human; it must
    // not be skipped just because no further pass exists to apply the result.
    retryAnswers = new Map();
    const storedMisses = stillEmpty.filter((label) => storedAnswers.has(normalizeLabel(label)));
    const timingMisses = storedMisses.filter((label) => !staleRetryCounts.get(normalizeLabel(label)));
    const staleMisses = storedMisses.filter((label) => staleRetryCounts.get(normalizeLabel(label)));
    const gapLabels = [...stillEmpty.filter((label) => !storedAnswers.has(normalizeLabel(label))), ...staleMisses];

    // Timing misses: same saved answer, just retry after the form settles. If it's still
    // wrong on the NEXT scan, that's a stale/mismatched answer, not a timing fluke --
    // escalate it to the gap list above instead of retrying the same value again.
    for (const label of timingMisses) {
      retryAnswers.set(label, storedAnswers.get(normalizeLabel(label)));
      staleRetryCounts.set(normalizeLabel(label), true);
    }

    // Answer gaps: call LLM once for all gap fields; save answers for reuse on later jobs.
    // Enrich role/options from DOM scan when the snapshot didn't capture them.
    if (gapLabels.length) {
      const gapQuestions = gapLabels.map((label) => {
        const snapField = snapFields.find((f) => normalizeLabel(f.label) === normalizeLabel(label)) || {};
        const domField = domFields.find((f) => normalizeLabel(f.label) === normalizeLabel(label)) || {};
        // Prefer DOM type info (more precise: 'react-select' vs 'native-select' vs 'text').
        const role = domField.type === 'react-select' || domField.type === 'native-select'
          ? 'combobox'
          : snapField.role || (domField.type === 'textarea' ? 'textarea' : 'textbox');
        const options = snapField.options?.length ? snapField.options : (domField.options || []);
        return { label, role, options };
      });
      // A React Select's real choices only exist once its menu is opened -- a closed-page
      // scan can't see them, so without this the LLM answers a multiple-choice question
      // blind and writes its own free-text sentence instead of picking one of the actual
      // options (confirmed live on a "which of these best describes..." field). Open each
      // still-optionless combobox gap and read its real options before asking for an answer.
      for (const question of gapQuestions) {
        if (question.role !== 'combobox' || question.options.length) continue;
        const key = normalizeLabel(question.label);
        if (!probedOptionsByLabel.has(key)) {
          probedOptionsByLabel.set(key, probeComboboxOptions(run, session, question.label));
        }
        question.options = probedOptionsByLabel.get(key);
      }
      try {
        let visionOptions;
        if (process.env.STAGE_ONE_VISION_MODEL && process.env.OPENROUTER_API_KEY) {
          const image = captureFillLoopScreenshot(run, session, tabIndex);
          if (image) visionOptions = { image, chat: (opts) => chatOllama({ ...opts, model: process.env.STAGE_ONE_VISION_MODEL }) };
        }
        const proposed = await timed('llm.gap_answers', () => proposeGapAnswers(person, gapQuestions, visionOptions));
        for (const [label, value] of Object.entries(proposed.answers || {})) {
          if (String(value || '').trim()) { retryAnswers.set(label, value); storedAnswers.set(normalizeLabel(label), value); }
        }
      } catch (err) {
        console.log(`[fill-loop] run=${runId} pass ${passCount}: LLM failed — ${err?.message}`);
        // LLM failed for this pass; timing misses still retry on the next pass.
      }
    }

    if (pass === MAX_FILL_PASSES - 1) {
      // No further pass exists to apply what was just proposed -- fill with it now and
      // take one final authoritative scan before this run is handed to a human, instead
      // of discarding a (possibly correct) answer that was never actually tried.
      if (retryAnswers.size > 0) {
        run([`-s=${session}`, 'tab-select', String(tabIndex)]);
        fillFromPlaybook({ session, playbook: buildRetryPlaybook(retryAnswers, jobForPlaybook) });
        sleep(1500);
        run([`-s=${session}`, 'tab-select', String(tabIndex)]);
        waitForForm(run, session);
        const finalScan = scanEmptyRequiredFields(run, session);
        const finalDomLabels = scanDomRequiredFields(run, session).map((f) => f.label);
        leftoverLabels = [...new Set([...finalScan.required, ...finalDomLabels])];
      } else {
        leftoverLabels = stillEmpty;
      }
      passTiming('ok');
      break;
    }
    passTiming('ok');
  }

  applyRunModel.updateRun(runId, {
    fill_passes: passCount,
    leftover_fields: leftoverLabels.length ? JSON.stringify(leftoverLabels) : null,
    status: leftoverLabels.length ? 'needs_input' : 'waiting',
  });
}

// A profile drives one application at a time. Review and paused tabs can stay
// open in the same browser while its queue advances.
function hasQueuedRun(email) {
  return applyRunModel.listQueuedRuns().some((run) => run.email === email);
}

function profileBrowserInUse(email) {
  return closingSessions.has(email) || hasStageActionForEmail(email) || [...runWorkers.keys(), ...stageWorkers.keys()]
    .some((id) => applyRunModel.getRunById(id)?.email === email);
}

export function promoteNextQueuedRun(email) {
  if (!email) return;
  if (applyRunModel.hasBusyRunForEmail(email) || profileBrowserInUse(email)) return;
  const queuedRun = applyRunModel.listQueuedRuns().find((row) => row.email === email);
  if (!queuedRun) return;

  const job = jobLinkModel.getJobLink(queuedRun.job_url);
  const person = listCustomers().find((p) => p.email === email);
  if (!job) { applyRunModel.updateRun(queuedRun.id, { status: 'error', error: 'This saved job was removed before your turn came up.' }); return; }
  if (!person) { applyRunModel.updateRun(queuedRun.id, { status: 'error', error: 'This customer was removed before your turn came up.' }); return; }

  if (isWorkdayJob(job.url)) {
    const readiness = stageOneReadiness({ role: 'admin' }, email, job.url);
    if (!readiness.profileReady || !readiness.chromeReady || !readiness.passwordReady) {
      applyRunModel.updateRun(queuedRun.id, { status: 'error', error: readiness.nextAction });
      return;
    }
    try {
      startStageOne({ role: 'admin' }, { email, url: job.url });
      applyRunModel.deleteRun(queuedRun.id);
    } catch (error) {
      applyRunModel.updateRun(queuedRun.id, { status: 'error', error: error.message });
    }
    return;
  }

  const savedFields = jobFieldModel.getJobFields(job.url);
  const questions = Array.isArray(savedFields) ? savedFields : [];
  try {
    requireCompleteProfile(person);
  } catch (error) {
    applyRunModel.updateRun(queuedRun.id, { status: 'error', error: error.message });
    return;
  }

  // The dedicated Chrome profile can only be opened once. Keep paused tabs in
  // that browser and open the next application in a separate tab.
  const reusable = applyRunModel.reusableRunForEmail(email);
  let batchSession;
  let isFirst;
  let chromeProfileFlags;
  if (reusable) {
    batchSession = reusable.batch_session;
    isFirst = false;
  } else {
    batchSession = person.chrome_profile ? `apply-${Date.now()}-${safeEmail(email)}` : `apply-${Date.now()}`;
    isFirst = true;
    if (person.chrome_profile) chromeProfileFlags = profileFlags(person.chrome_profile, person.email);
  }
  // Flip status away from 'queued' in the same update as batch_session -- otherwise the
  // row briefly matches both listQueuedRuns and listUnclosedRuns (batch_session set, status
  // still 'queued'), showing in both Dashboard cards until the forked worker's own update lands.
  applyRunModel.updateRun(queuedRun.id, { status: 'opening', batch_session: batchSession });
  const run = applyRunModel.getRunById(queuedRun.id);
  launchRun(run, job, person, questions, { batchSession, isFirst, chromeProfileFlags }).catch(() => {});
  ensureRunScreenshotMonitor(run.id);
}

// Safety net: catches any customer whose queue should have moved on but didn't get an
// immediate promotion (e.g. a long-running Workday job reaching "waiting" has no exit
// event to hook). Cheap -- just reads the table -- safe to call often.
export function sweepQueuedRuns() {
  const emails = [...new Set(applyRunModel.listQueuedRuns().map((row) => row.email))];
  for (const email of emails) {
    try { promoteNextQueuedRun(email); } catch (error) { console.error('[queue] sweep failed for', email, error.message); }
  }
}

const INTERNAL_ADMIN = { role: 'admin' };
let resumePrepRunning = false;

// Pre-tailors each queued job's resume while it's still waiting in line, one at a time --
// same sequential pattern optimizeAllProfiles already uses for the "Optimize N resumes"
// button, just triggered by the queue sweep instead of a click. By the time a customer's
// turn comes up (promoteNextQueuedRun), resumePathFor() in the fill path then finds an
// already-ready, JD-tailored resume instead of falling back to their generic default.
// The resumePrepRunning flag keeps this to one job at a time across sweep ticks (an LLM
// call per resume already takes longer than the 5s sweep interval) and lets a fresh sweep
// pick up anything queued after the previous pass finished.
export function sweepQueuedResumePrep() {
  if (resumePrepRunning) return;
  resumePrepRunning = true;
  (async () => {
    try {
      for (const queuedRun of applyRunModel.listQueuedRuns()) {
        const existing = latestPreparedJob(queuedRun.job_url, queuedRun.email);
        if (existing?.resume_path && fs.existsSync(existing.resume_path)) continue;
        try {
          const scored = await scoreForCustomer(INTERNAL_ADMIN, { url: queuedRun.job_url, email: queuedRun.email });
          if (scored.rejected || !scored.has_resume || !scored.has_jd) continue;
          await optimizeResume(INTERNAL_ADMIN, { url: queuedRun.job_url, email: queuedRun.email });
        } catch (error) {
          console.error('[queue-resume] prepare failed for', queuedRun.email, queuedRun.job_url, error.message);
        }
      }
    } finally {
      resumePrepRunning = false;
    }
  })();
}

// Statuses the screenshot monitor still treats as "worth re-checking": a
// normal pause for missing fields, and also a failed fill -- "could not
// verify the application form" is often just a timing miss against a slow
// multi-step page (e.g. a signup wizard), not a truly dead run. As long as
// the tab is still open, a page that's since changed (the admin signed up,
// filled fields, or clicked through by hand) deserves the same automatic
// re-check a 'needs_input' pause already gets.
const RECHECKABLE_STATUSES = ['needs_input', 'error'];

// A flaky required-field scan (a dropdown caught mid-open, an async section still
// loading) can make the SAME page look "different" on every poll, driving an endless
// continuing -> filling -> needs_input cycle on one page the bot can never actually get
// past. Cap it: once a page has had this many automatic re-fill attempts, stop retrying
// it on its own and leave it for a human (retryRun) instead of looping forever.
const MAX_PAGE_ATTEMPTS = 2;

// The screenshot monitor reads the paused tab without selecting it or clicking
// its controls. Only the main process dispatches any resulting continuation.
export function checkNeedsInputProgress(run, cli = runCli) {
  if (!run || !RECHECKABLE_STATUSES.includes(run.status) || !run.batch_session || run.tab_index == null || isWorkdayJob(run.job_url)) return;
  try {
    const response = cli([`-s=${run.batch_session}`, 'run-code', `async page => {
      // Same reasoning as the screenshot monitor: identify the tab by its
      // applicationProofTab tag/index, not by still being on the original employer host,
      // since some ATS flows redirect this tab to a different domain mid-application.
      const tab = (${applicationProofTab.toString()})(page, ${Number(run.id)}, ${JSON.stringify(run.tab_index ?? null)});
      if (!tab) return null;
      return { url: tab.url(), snapshot: await tab.locator('body').ariaSnapshot() };
    }`], { observation: true });
    const result = JSON.parse(response.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1] || 'null');
    if (!result || !RECHECKABLE_STATUSES.includes(applyRunModel.getRunById(run.id)?.status)) return;
    const { url: pageUrl, snapshot } = result;
    const stillEmpty = remainingRequired(snapshot).map(({ label }) => label);

    if (!/(?:textbox|combobox|checkbox) "/.test(snapshot)) {
      applyRunModel.updateRun(run.id, { status: 'waiting', leftover_fields: null, error: null, page_url: pageUrl, page_attempts: 0 });
      return;
    }

    const previous = [...new Set(JSON.parse(run.leftover_fields || '[]'))].sort();
    const current = [...stillEmpty].sort();
    const sameSet = previous.length === current.length && previous.every((label, i) => label === current[i]);
    if (sameSet) return; // Nothing has changed since the admin was last shown this page.

    if (!current.length) {
      // Every required field is filled (the admin must have completed them by hand) and
      // the form is still open -- ready for the admin's own review and submit click.
      applyRunModel.updateRun(run.id, { status: 'waiting', leftover_fields: null, error: null, page_url: pageUrl, page_attempts: 0 });
      return;
    }

    const samePage = run.page_url === pageUrl;
    const attempts = samePage ? (run.page_attempts || 0) + 1 : 1;
    if (samePage && attempts > MAX_PAGE_ATTEMPTS) {
      applyRunModel.updateRun(run.id, {
        status: 'error',
        error: `Stopped after ${MAX_PAGE_ATTEMPTS} automatic attempts on this page. Fill these by hand or use Retry: ${current.join(', ')}`,
        leftover_fields: JSON.stringify(current),
        page_url: pageUrl,
        page_attempts: attempts,
      });
      return;
    }

    // A different, non-empty set of required fields now shows -- a new page/step appeared.
    applyRunModel.updateRun(run.id, { status: 'continuing', error: null, page_url: pageUrl, page_attempts: attempts });
  } catch (error) {
    console.error('[needs-input-check]', run.id, error.message);
  }
}

// Runs in the main process (unlike checkNeedsInputProgress above): picks up anything
// flagged 'continuing' and actually forks the resumed fill worker, so it's tracked in
// THIS process's own runWorkers map -- the same one "Stop this task" looks up.
export function sweepContinuingRuns() {
  for (const run of applyRunModel.listRunsByStatus('continuing')) {
    if (applyRunModel.hasBusyRunForEmail(run.email, { resuming: true }) || profileBrowserInUse(run.email)) continue;
    try {
      if (isWorkdayJob(run.job_url)) {
        applyRunModel.updateRun(run.id, { status: 'awaiting_auth' });
        startAutomaticApplication(run.id);
      } else {
        applyRunModel.updateRun(run.id, { status: 'filling' });
        dispatchWorker('continue', [run.id], run.id);
      }
    } catch (error) {
      applyRunModel.updateRun(run.id, { status: 'needs_input', error: error.message });
    }
  }
}

const runWorkers = new Map();
const closingSessions = new Set();

function dispatchWorker(action, args, id) {
  const child = fork(new URL('./applyRunWorker.js', import.meta.url), [], { detached: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, APPLY_RUN_WORKER: '1' } });
  runWorkers.set(id, child);
  const fail = (message) => {
    if (!['error', 'stopped'].includes(applyRunModel.getRunById(id)?.status)) applyRunModel.updateRun(id, { status: 'error', error: message });
  };
  child.on('error', (error) => fail(`Apply worker failed: ${error.message}`));
  child.on('exit', (code) => {
    runWorkers.delete(id);
    if (code !== 0) { fail(`Apply worker exited (${code}). Check Chrome before retrying.`); return; }
    const settled = applyRunModel.getRunById(id);
    if (['waiting', 'needs_input'].includes(settled?.status)) { try { promoteNextQueuedRun(settled.email); } catch { /* the periodic sweep retries */ } }
  });
  child.send({ action, args });
}

function launchRun(...args) {
  dispatchWorker('launch', args, args[0].id);
  return Promise.resolve();
}

// Builds this person's fill-in values for a job's questions, whether they
// came from a successful pre-read or a live extraction once a run actually
// landed on the page. Shared by a fresh launch and a recheck of an existing
// tab -- both need the exact same answer-matching logic.
function buildApplyPlaybook(job, person, rawQuestions, { resumePath, reviewedAnswers, savedAnswers }) {
  const bound = bindQuestions(rawQuestions, person).map((q) => {
    if (q.role === 'upload') return { ...q, value: resumePath };
    const key = questionKey(q.label);
    if (reviewedAnswers.has(key)) return { ...q, value: reviewedAnswers.get(key) };
    if (q.value) return q;
    const saved = savedAnswers[q.label] || savedAnswers[key] || '';
    return { ...q, value: saved };
  });
  const posting = getJobDescription(job.url);
  const jobForPlaybook = {
    job_url: job.url,
    job_title: posting?.title || job.title || '',
    company: job.company || '',
  };
  return playbookFromQuestions(jobForPlaybook, bound);
}

// Classifies whatever page a tab is currently showing -- a fresh navigation
// (executeLaunchRun) or an existing tab being rechecked (executeRecheckRun)
// -- and either logs in, starts a signup, or fills the application form.
// questions may be [] (gated/unreadable at pre-read time, or never read at
// all); in that case fields are extracted live from the page actually shown.
async function fillLandedPage({ run, job, person, batchSession, questions, ctx }) {
  const tree = waitForForm(runCli, batchSession);
  const pageType = detectPageType(tree);
  let playbook = questions.length ? buildApplyPlaybook(job, person, questions, ctx) : '';

  if (pageType === 'login' || pageType === 'signup') {
    const domain = extractDomain(job.url);
    const cred = customerCredentialModel.getCredential(person.id, domain);

    if (cred && pageType === 'login') {
      // Already have credentials — log in directly.
      applyRunModel.updateRun(run.id, { status: 'logging_in' });
      fillLoginForm(runCli, batchSession, tree, { email: cred.login_email }, cred.password);
      customerCredentialModel.touchCredential(person.id, domain);
      sleep(2000);
      // Wait for the application form to appear after login.
      const postLoginTree = waitForForm(runCli, batchSession);
      if (!questions.length) {
        const live = publicQuestions(postLoginTree);
        if (live.length) playbook = buildApplyPlaybook(job, person, live, ctx);
      }
      await runFillLoop(runCli, batchSession, person, playbook, run.id);
    } else {
      // Signup: generate a password, fill the form, save credentials, then pause.
      const password = generatePassword();
      fillSignupForm(runCli, batchSession, tree, person, password);
      customerCredentialModel.upsertCredential(person.id, domain, person.email, password);
      applyRunModel.updateRun(run.id, { status: 'needs_signup' });
      // Return here — admin must verify the email then click Resume.
      return;
    }
  } else {
    // Normal application form (or unknown page that we attempt to fill anyway).
    if (!questions.length) {
      const live = publicQuestions(tree);
      if (live.length) playbook = buildApplyPlaybook(job, person, live, ctx);
    }
    await runFillLoop(runCli, batchSession, person, playbook, run.id);
  }
}

export async function executeLaunchRun(run, job, person, questions, { batchSession, isFirst, chromeProfileFlags } = {}) {
  // Yield so the HTTP 202 response can be sent before blocking synchronous work starts.
  await new Promise((resolve) => setImmediate(resolve));
  // Reuses the same span/state instrumentation the Workday flow already writes to
  // application_timing_spans -- lets us see where legacy fill time actually goes.
  enterApplicationTrace(run.id);
  try {
    requireCompleteProfile(person);
    if (isWorkdayJob(job.url)) throw new Error('Workday application filling is disabled. Use Open job and sign in for Stage 1.');
    applyRunModel.updateRun(run.id, { status: 'opening' });
    chromeProfileFlags = prepareCustomerChrome(profileFlags(person.chrome_profile, person.email), person.email);

    const ctx = {
      resumePath: resumePathFor(job, person),
      reviewedAnswers: new Map(listAnswers(person.id).filter((row) => row.source === 'human').map((row) => [row.question_key, row.value])),
      savedAnswers: answersFor(person.id),
    };

    if (isFirst) {
      // First customer in this batch (or sole customer in a profile-specific window):
      // open Chrome and navigate to the job URL.
      openHeaded('https://myaccount.google.com/', {
        session: batchSession,
        userDataDir: chromeProfileFlags?.userDataDir,
        profileDirectory: chromeProfileFlags?.profileDirectory,
      });
      verifyCustomerSignin(runCli, batchSession, person.email);
      const navigation = runCli([`-s=${batchSession}`, 'goto', job.url]);
      if (navigation.status !== 0 || /### Error/.test(navigation.stdout)) throw new Error('Could not open the job after verifying Google sign-in.');
    } else {
      // Subsequent customers: open a new tab in the already-open Chrome window.
      const opened = runCli([`-s=${batchSession}`, 'tab-new', job.url]);
      if (opened.status !== 0 || /### Error/.test(opened.stdout)) throw new Error('Could not open a new application tab.');
      sleep(500); // Wait for the new tab to register.
    }

    // Identify which tab index was just opened (the selected tab after open/tab-new).
    const tabListOut = runCli([`-s=${batchSession}`, 'tab-list']);
    const tabs = parseTabList(tabListOut.stdout);
    const selectedTab = tabs.find((t) => t.selected) || tabs[tabs.length - 1];
    const tabIndex = selectedTab?.index ?? 0;
    applyRunModel.updateRun(run.id, { tab_index: tabIndex });
    rememberApplicationProofTab(run, tabIndex, runCli);

    // Explicitly select this tab before filling (defensive against race conditions).
    runCli([`-s=${batchSession}`, 'tab-select', String(tabIndex)]);

    applyRunModel.updateRun(run.id, { status: 'filling' });

    await fillLandedPage({ run, job, person, batchSession, questions, ctx });
  } catch (error) {
    applyRunModel.updateRun(run.id, {
      status: 'error',
      error: String(error?.message || error || 'Unknown error'),
    });
  }
}

// ============================================================
// resumeRun — called after admin clicks "Resume after email verify"
// Finds the still-open tab, logs in with saved credentials, then
// runs the full fill loop as if the form was just opened.
// ============================================================
export async function resumeRun(user, id) {
  requireAdmin(user);
  dispatchWorker('resume', [user, id], id);
}

export async function executeResumeRun(user, id) {
  requireAdmin(user);
  const run = applyRunModel.getRunById(id);
  if (!run) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  if (isWorkdayJob(run.job_url)) throw new Error('Use the Stage 1 Continue controls for Workday sign-in. Application filling is disabled.');
  if (run.status !== 'needs_signup') {
    const error = new Error('Run is not in needs_signup state');
    error.status = 400;
    throw error;
  }

  // Yield so the HTTP 200 response is sent before blocking work begins.
  await new Promise((resolve) => setImmediate(resolve));

  try {
    const domain = extractDomain(run.job_url);
    const customers = listCustomers();
    const person = customers.find((p) => p.email === run.email);
    if (!person) throw new Error(`Customer ${run.email} not found`);
    requireCompleteProfile(person);

    const cred = customerCredentialModel.getCredential(person.id, domain);
    if (!cred) throw new Error(`No saved credentials for domain: ${domain}`);

    applyRunModel.updateRun(id, { status: 'logging_in' });

    // Select this customer's tab before interacting.
    runCli([`-s=${run.batch_session}`, 'tab-select', String(run.tab_index)]);

    const tree = waitForForm(runCli, run.batch_session);
    fillLoginForm(runCli, run.batch_session, tree, { email: cred.login_email }, cred.password);
    customerCredentialModel.touchCredential(person.id, domain);
    sleep(2000);

    // Wait for the application form to appear after login.
    waitForForm(runCli, run.batch_session);

    // Rebuild the playbook from saved job fields + customer answers.
    const questions = jobFieldModel.getJobFields(run.job_url) || [];
    const savedAnswers = answersFor(person.id);
    const reviewedAnswers = new Map(listAnswers(person.id).filter((row) => row.source === 'human').map((row) => [row.question_key, row.value]));
    const resumePath = resumePathFor({ url: run.job_url }, person);
    const bound = bindQuestions(questions, person).map((q) => {
      if (q.role === 'upload') return { ...q, value: resumePath };
      const key = questionKey(q.label);
      if (reviewedAnswers.has(key)) return { ...q, value: reviewedAnswers.get(key) };
      if (q.value) return q;
      const saved = savedAnswers[q.label] || savedAnswers[key] || '';
      return { ...q, value: saved };
    });
    const posting = getJobDescription(run.job_url);
    const jobForPlaybook = {
      job_url: run.job_url,
      job_title: posting?.title || run.job_title || '',
      company: run.company || '',
    };
    const playbook = playbookFromQuestions(jobForPlaybook, bound);

    applyRunModel.updateRun(id, { status: 'filling' });
    await runFillLoop(runCli, run.batch_session, person, playbook, id);
  } catch (error) {
    applyRunModel.updateRun(id, {
      status: 'error',
      error: String(error?.message || error || 'Unknown error'),
    });
  }
}

// Resumes filling after checkNeedsInputProgress detects the admin advanced to a new
// page/step of a multi-page form. There's no pre-read question list for a page that's
// never been scanned before, so this starts from an empty playbook -- the fill loop's own
// gap-fill path (LLM, grounded in the customer's profile/resume and this page's live
// fields and options) handles every field on its first scan, exactly as it would for any
// other unanswered field.
//
// Confirmed live (Dolby/SuccessFactors): this was originally written assuming a human had
// already navigated past any sign-in wall before clicking Continue. Once "Trigger bot" made
// every "Currently applying" status resumable (not just ones an admin had already advanced
// by hand), that assumption stopped holding -- the tab can easily have drifted back onto an
// employer sign-in page (a session timeout, for one) by the time this runs. Without this
// check, runFillLoop had no idea it was looking at a login form instead of the application,
// and tried to gap-fill "Email Address"/"Password" with its normal application-question
// logic -- which is exactly the nonsense fill this was supposed to never do. Route through
// the exact same detectPageType branching executeLaunchRun's fillLandedPage already uses.
export async function executeContinueRun(id) {
  const run = applyRunModel.getRunById(id);
  if (!run) return;
  const person = listCustomers().find((p) => p.email === run.email);
  if (!person) { applyRunModel.updateRun(id, { status: 'error', error: 'Customer was removed before continuation.' }); return; }
  enterApplicationTrace(id);
  try {
    runCli([`-s=${run.batch_session}`, 'tab-select', String(resolveTabIndex(runCli, run))]);
    const tree = waitForForm(runCli, run.batch_session);
    const pageType = detectPageType(tree);
    if (pageType === 'login' || pageType === 'signup') {
      const domain = extractDomain(run.job_url);
      const cred = customerCredentialModel.getCredential(person.id, domain);
      if (pageType === 'login' && cred) {
        applyRunModel.updateRun(id, { status: 'logging_in' });
        fillLoginForm(runCli, run.batch_session, tree, { email: cred.login_email }, cred.password);
        customerCredentialModel.touchCredential(person.id, domain);
        sleep(2000);
        waitForForm(runCli, run.batch_session);
        applyRunModel.updateRun(id, { status: 'filling' });
        await runFillLoop(runCli, run.batch_session, person, '', id);
      } else if (pageType === 'signup') {
        const password = generatePassword();
        fillSignupForm(runCli, run.batch_session, tree, person, password);
        customerCredentialModel.upsertCredential(person.id, domain, person.email, password);
        applyRunModel.updateRun(id, { status: 'needs_signup', error: null });
      } else {
        // A login wall with no saved credentials for this site -- there's nothing to
        // automatically fill here; a human has to sign in (or save credentials) first.
        applyRunModel.updateRun(id, {
          status: 'needs_input',
          error: `This page is asking to sign in to ${domain}, and there are no saved credentials for it. Sign in manually in Chrome (or save login credentials for this site), then trigger the bot again.`,
        });
      }
      return;
    }
    await runFillLoop(runCli, run.batch_session, person, '', id);
  } catch (error) {
    applyRunModel.updateRun(id, { status: 'error', error: String(error?.message || error || 'Unknown error') });
  }
}

export function listRuns(user, { url, date } = {}) {
  requireAdmin(user);
  const normalizedUrl = url ? normalizeJobUrl(url) : undefined;
  return applyRunModel.listRuns({ job_url: normalizedUrl, date });
}

// Attaches the resume path this run would use -- the ATS-tailored one for this exact job if
// one exists on disk, else the customer's default resume. Same lookup `resumePathFor` makes
// for the real upload, so what's shown always matches what would actually go out.
function withResumePath(runs, customersByEmail) {
  return runs.map((run) => {
    const person = customersByEmail.get(run.email);
    return { ...run, resume_path: person ? resumePathFor({ url: run.job_url }, person) : null };
  });
}

// Cross-job, cross-day view for the Dashboard page: every run still in progress
// ("Currently applying"), and the most recent runs an admin has already stopped
// ("Previously applied"). This app never auto-submits, so "stopped" is the closest
// existing signal to "done with this one" until a dedicated close-and-record step exists.
export function dashboardRuns(user) {
  requireAdmin(user);
  const customersByEmail = new Map(listCustomers().map((person) => [person.email, person]));
  return {
    queued: withResumePath(applyRunModel.listQueuedRuns(), customersByEmail),
    active: withResumePath(applyRunModel.listUnclosedRuns(), customersByEmail),
    closed: withResumePath(applyRunModel.listClosedRuns(), customersByEmail),
  };
}

export async function stopAllRuns(user) {
  requireAdmin(user);
  const runs = applyRunModel.listUnclosedRuns();
  const errors = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, runs.length) }, async () => {
    while (next < runs.length) {
      const run = runs[next++];
      try { await stopRun(user, run.id); }
      catch (error) { errors.push({ id: run.id, email: run.email, error: error.message }); }
    }
  }));
  return { stopped: runs.length - errors.length, errors };
}

export async function stopRun(user, id) {
  requireAdmin(user);
  const run = applyRunModel.getRunById(id);
  if (!run) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  applyRunModel.updateRun(id, { status: 'stopped' });
  const sharedSession = applyRunModel.hasOtherOpenRunInSession(run);
  if (run.batch_session && !sharedSession) {
    closingSessions.add(run.email);
    cancelBrowserCommands(run.batch_session);
  }
  cancelAgentDecisions(run.id);
  const monitor = stageMonitorWorkers.get(id) || runScreenshotWorkers.get(id);
  if (monitor) {
    try { process.kill(-monitor.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    stageMonitorWorkers.delete(id);
    runScreenshotWorkers.delete(id);
  }
  const worker = runWorkers.get(id) || stageWorkers.get(id);
  if (worker) {
    try { process.kill(-worker.pid, 'SIGKILL'); } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
    runWorkers.delete(id);
    stageWorkers.delete(id);
  }
  // Other jobs still use this session and their tab indexes must stay valid.
  if (run.batch_session && !sharedSession) {
    try {
      await new Promise((resolve, reject) => {
        execFile('playwright-cli', [`-s=${run.batch_session}`, 'close'], { timeout: 10000 }, (error, stdout) => {
          if (error || /### Error/.test(stdout || '')) {
            const message = 'Run stopped, but Chrome could not be confirmed closed. Close its automation window manually.';
            applyRunModel.updateRun(id, { error: message });
            reject(new Error(message));
          } else resolve();
        });
      });
    } finally {
      closingSessions.delete(run.email);
    }
  }
  try { promoteNextQueuedRun(run.email); } catch { /* the periodic sweep retries */ }
  return { ok: true };
}

const PAUSABLE_STATUSES = ['opening', 'awaiting_auth', 'filling', 'logging_in', 'continuing', 'needs_signup', 'needs_input', 'error', 'waiting'];

// Admin-initiated version of a 'needs_input' pause: stop the active worker but keep the
// browser/tab open exactly as-is (unlike Stop, which ends the task for good), so the
// customer's queue can move on to the next job in the same shared browser while this one
// waits for the admin to come back and click "Continue this task".
export async function pauseRun(user, id) {
  requireAdmin(user);
  const run = applyRunModel.getRunById(id);
  if (!run) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  if (!PAUSABLE_STATUSES.includes(run.status)) {
    const error = new Error('This task cannot be paused right now.');
    error.status = 400;
    throw error;
  }
  cancelAgentDecisions(run.id);
  const worker = runWorkers.get(id) || stageWorkers.get(id);
  if (worker) {
    try { process.kill(-worker.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    runWorkers.delete(id);
    stageWorkers.delete(id);
  }
  applyRunModel.updateRun(id, { status: 'paused', error: null });
  try { promoteNextQueuedRun(run.email); } catch { /* the periodic sweep retries */ }
  return { ok: true };
}

// Hands the paused run back to the same 'continuing' pickup sweepContinuingRuns already
// uses for an automatic pause -- it waits for this customer's browser to be free (the
// job that took over when this one paused may still be running) before resuming.
// Resumable from every status under "Currently applying" where the bot isn't already
// actively doing something right now: an admin-initiated pause ('paused'), a page the bot
// stopped on because it needed a human to fill or decide something ('needs_input' or
// 'needs_signup'), one it simply couldn't get past on its own ('error'), or one it already
// finished a pass on and is just sitting ready for review ('waiting' -- e.g. to pick up any
// field a later profile edit now answers). Deliberately excludes the statuses where a
// worker is already running (opening/awaiting_auth/filling/logging_in/continuing) --
// nothing to "trigger" there, it's already going. Underneath, this is always the same
// thing -- sweepContinuingRuns picks up the 'continuing' status and runs the real fill loop
// against whatever's CURRENTLY on the page, filling any remaining required fields and
// continuing through further pages of the same application until the next review point or
// interruption, never restarting the job from scratch. That's why one mechanism covers
// "un-pause" and "trigger the bot to keep going from here" equally well -- the tab and its
// progress are already exactly where they need to be either way.
const RESUMABLE_STATUSES = ['paused', 'needs_input', 'needs_signup', 'error', 'waiting'];
export async function continueRun(user, id) {
  requireAdmin(user);
  const run = applyRunModel.getRunById(id);
  if (!run) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  if (!RESUMABLE_STATUSES.includes(run.status)) {
    const error = new Error('This task cannot be resumed from its current status.');
    error.status = 400;
    throw error;
  }
  applyRunModel.updateRun(id, { status: 'continuing', error: null });
  return { ok: true };
}

// Confirmed live (Nimble Way, run 328): a stored tab_index is only ever a snapshot of
// where this run's tab sat in the window at the moment it was recorded -- other tabs in
// the same shared window open and close constantly as other jobs run, so by the time an
// admin clicks "Auto-upload resume" (often much later than the original fill pass), the
// position has very likely drifted. tab-select on the stale index silently lands on
// whatever UNRELATED job now sits there instead -- no error, just the wrong tab, which is
// why findAttachButton (reading that wrong tab's own form) reported nothing to attach.
// Resolve the tab the same tag-aware way focusRun/screenshots already do, and select
// wherever it actually is right now.
function resolveTabIndex(cli, run) {
  const result = cli([`-s=${run.batch_session}`, 'run-code', `async page => {
    const tab = (${applicationProofTab.toString()})(page, ${Number(run.id)}, ${JSON.stringify(run.tab_index ?? null)});
    if (!tab) return { index: null };
    return { index: page.context().pages().indexOf(tab) };
  }`]);
  const payload = JSON.parse(String(result?.stdout || '').match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1] || '{}');
  return typeof payload.index === 'number' && payload.index >= 0 ? payload.index : run.tab_index;
}

// Shared by both the automatic-path and the manually-chosen-file path below -- a human
// clicking the page's own upload control can never see a real OS file picker, because
// every tab this automation controls has Playwright's file-chooser interception on for
// its whole life, so that click is silently swallowed no matter who makes it. This reuses
// the exact same click-then-CLI-upload path an automatic 'attach' question already uses,
// just triggered on demand, with whichever resumePath the caller already resolved.
function attachResumeToRun(run, resumePath, cli) {
  if (!resumePath || !fs.existsSync(resumePath)) {
    const error = new Error('That resume file could not be found.');
    error.status = 400;
    throw error;
  }
  // Confirmed live (Clera/Ashby, run 313): a pending file chooser left behind by an
  // earlier, never-finished attach attempt on this SAME shared session -- not necessarily
  // this run's own -- blocks every future run-code/tab-select/snapshot call outright, with
  // no indication why. Both the automatic upload and this manual-pick path hit the exact
  // same failure mode focusRun already had to guard against; clear it the same way before
  // doing anything else.
  clearPendingFileChoosers(cli, run.batch_session, resumePath);
  cli([`-s=${run.batch_session}`, 'tab-select', String(resolveTabIndex(cli, run))]);
  const tree = waitForForm(cli, run.batch_session);
  if (!findAttachButton(tree)) {
    const error = new Error('No upload control was found on this page.');
    error.status = 400;
    throw error;
  }
  const result = fillFromPlaybook({ session: run.batch_session, playbook: `Resume/CV - attach - ${resumePath}`, tree, run: cli });
  if (!result.filled.includes('Resume/CV')) {
    const error = new Error('Could not upload the resume. Check the customer Chrome window.');
    error.status = 500;
    throw error;
  }
  return { ok: true, resumePath };
}

function requireUploadableRun(id) {
  const run = applyRunModel.getRunById(id);
  if (!run) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  if (run.status === 'stopped' || !run.batch_session || run.tab_index == null) {
    const error = new Error('This task has no open browser tab to upload into.');
    error.status = 400;
    throw error;
  }
  return run;
}

export async function uploadResumeForRun(user, id, cli = runCli) {
  requireAdmin(user);
  const run = requireUploadableRun(id);
  const person = listCustomers().find((p) => p.email === run.email);
  if (!person) {
    const error = new Error('Customer not found');
    error.status = 400;
    throw error;
  }
  const resumePath = resumePathFor({ url: run.job_url }, person);
  if (!resumePath || !fs.existsSync(resumePath)) {
    const error = new Error('No resume file is available for this customer.');
    error.status = 400;
    throw error;
  }
  return attachResumeToRun(run, resumePath, cli);
}

// Playwright's interception (see attachResumeToRun above) means the ONLY way to ever get
// a real, human-usable OS file dialog for one of these tabs is to ask for a file somewhere
// else entirely -- outside the browser, on the Mac this backend itself runs on, using
// macOS's own native file picker (osascript). This is why "Auto-upload resume" and this
// button are different actions: that one always uses the file this app already picked for
// the job; this one lets a human override that choice -- useful whenever the automatic
// pick was wrong, or the admin wants to hand-pick a different file for this one attempt.
// Delivery into the page still goes through the exact same click+CLI-upload mechanism --
// there's no other way into an intercepted tab.
function pickFileNative({ prompt, defaultLocation } = {}) {
  return new Promise((resolve, reject) => {
    const locationClause = defaultLocation && fs.existsSync(defaultLocation)
      ? ` default location (POSIX file ${JSON.stringify(defaultLocation)})` : '';
    const script = `POSIX path of (choose file with prompt ${JSON.stringify(prompt || 'Select a file')}${locationClause} of type {"docx", "doc", "pdf", "txt", "rtf"})`;
    // Unbounded-feeling but not literally unbounded: a human actively browsing Finder can
    // reasonably take a few minutes; this is a deliberate, user-paced action, not a
    // background tick, so it gets a much longer budget than any other browser/CLI command
    // in this service.
    execFile('osascript', ['-e', script], { timeout: 10 * 60 * 1000 }, (error, stdout) => {
      if (error) {
        if (/User canceled/i.test(error.message)) return resolve(null);
        return reject(error);
      }
      resolve(stdout.trim());
    });
  });
}

export async function pickAndUploadResumeForRun(user, id, cli = runCli, pickFile = pickFileNative) {
  requireAdmin(user);
  const run = requireUploadableRun(id);
  const person = listCustomers().find((p) => p.email === run.email);
  if (!person) {
    const error = new Error('Customer not found');
    error.status = 400;
    throw error;
  }
  const suggested = resumePathFor({ url: run.job_url }, person) || person.default_resume || '';
  const picked = await pickFile({
    prompt: `Select the resume to upload for ${run.job_title || 'this job'}${run.company ? ` at ${run.company}` : ''}`,
    defaultLocation: suggested ? path.dirname(suggested) : undefined,
  });
  if (!picked) {
    const error = new Error('No file was selected.');
    error.status = 400;
    throw error;
  }
  return attachResumeToRun(run, picked, cli);
}

// On-demand version of the background screenshot tick: an admin wants proof right now
// (most often right after submitting by hand), not whenever the next ~10s poll happens to
// land. Reuses captureRunScreenshot exactly as the worker does, including its own
// submission-confirmation check -- if the page the tab is currently showing reads as a
// real "application submitted" confirmation for this job, the screenshot is kept
// permanently in that job's own CompanyApply folder, not just as the live status image.
export async function captureRunScreenshotNow(user, id, cli = runCli) {
  requireAdmin(user);
  const run = applyRunModel.getRunById(id);
  if (!run) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  if (!run.batch_session || run.tab_index == null) {
    const error = new Error('This task has no open browser tab to screenshot.');
    error.status = 400;
    throw error;
  }
  // force: true -- this is a deliberate human click, often used after manually submitting
  // a job our own automation had already given up on (status 'error'/'paused'). The
  // automatic background tick stays conservative; this on-demand path shouldn't refuse to
  // recognize a real "thank you for applying" page just because of the run's status label.
  const result = await captureRunScreenshot(run, cli, { force: true });
  if (!result.captured) {
    const error = new Error(result.message || 'Could not capture a screenshot right now.');
    error.status = 409;
    throw error;
  }
  return result;
}

// The "I submitted this myself" button: unlike captureRunScreenshotNow, this never asks
// the text check or the vision check whether the page looks submitted -- the admin is
// directly asserting it, which is more certain than any heuristic trying to infer it. Still
// takes a real screenshot of whatever the page looks like right now and saves it as
// permanent proof next to that job's resume, exactly like an automatically-detected
// confirmation would, and moves the run to 'submitted' (out of "Currently applying").
export async function markRunSubmittedForRun(user, id, cli = runCli) {
  requireAdmin(user);
  const run = applyRunModel.getRunById(id);
  if (!run) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  if (!run.batch_session || run.tab_index == null) {
    const error = new Error('This task has no open browser tab to screenshot.');
    error.status = 400;
    throw error;
  }
  const result = await captureRunScreenshot(run, cli, { force: true, forceConfirmed: true });
  if (!result.captured) {
    const error = new Error(result.message || 'Could not capture a screenshot right now.');
    error.status = 409;
    throw error;
  }
  return result;
}

// A pending file-chooser modal state -- left behind by an earlier, never-finished attach
// attempt (confirmed live: SmartRecruiters' "Easy apply" widget is one real source) --
// blocks EVERY future run-code call on that whole session outright, with no indication
// of why. Clearing it needs some real file to hand the chooser; this customer's own
// resume is as good as any, since that's what the stuck chooser was almost certainly
// waiting for anyway.
function clearPendingFileChoosers(cli, batchSession, resumePath) {
  if (!resumePath) return;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    let result;
    try { result = cli([`-s=${batchSession}`, 'upload', resumePath], { timeoutMs: 15000 }); }
    catch { break; }
    if (/can only be used when there is related modal state present/.test(String(result?.stdout || ''))) break;
  }
}

export function focusRun(user, id, cli = runCli, ensureMonitor = ensureRunScreenshotMonitor) {
  requireAdmin(user);
  const run = applyRunModel.getRunById(id);
  if (!run) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  if (!run.batch_session || run.tab_index == null) {
    const error = new Error('This task has no open browser tab to open.');
    error.status = 400;
    throw error;
  }
  // A backend restart silently kills this run's background screenshot worker with nothing
  // to bring it back (see reconcileScreenshotMonitors for the boot-time case) -- an admin
  // reaching for "Open in Chrome" is exactly the moment they're about to review or submit,
  // so make sure capturing (and submission-proof detection) is actually running again
  // before they do. A no-op if it's already alive.
  ensureMonitor(run.id);
  // Confirmed live: a stuck pending file chooser on the session blocks run-code
  // outright (a totally different, much more opaque failure than "wrong tab") --
  // clear that first, using whatever resume this customer would upload anyway.
  const person = listCustomers().find((p) => p.email === run.email);
  if (person) clearPendingFileChoosers(cli, run.batch_session, resumePathFor({ url: run.job_url }, person));
  // Confirmed live: a plain positional tab_index silently does nothing once it's
  // drifted (another tab in this shared window opened or closed since this run's tab
  // was recorded) -- "Open in Chrome" looked completely dead, no error, nothing moved.
  // Identify the tab the same robust way screenshots/recovery already do: match its
  // own tag first, falling back to the index only if untagged.
  const result = cli([`-s=${run.batch_session}`, 'run-code', `async page => {
    const tab = (${applicationProofTab.toString()})(page, ${Number(run.id)}, ${JSON.stringify(run.tab_index ?? null)});
    if (!tab) throw new Error('No matching tab is available');
    await tab.bringToFront();
    return { ok: true };
  }`]);
  if (result.status !== 0 || /### Error/.test(result.stdout || '')) {
    const error = new Error('Could not find this job’s tab in the customer’s Chrome window. It may have closed.');
    error.status = 404;
    throw error;
  }
  return { ok: true };
}

export function retryRun(user, id) {
  requireAdmin(user);
  const orig = applyRunModel.getRunById(id);
  if (!orig) {
    const error = new Error('Run not found');
    error.status = 404;
    throw error;
  }
  if (!['error', 'stopped'].includes(orig.status)) {
    const error = new Error('Can only retry failed or stopped runs');
    error.status = 400;
    throw error;
  }
  const job = jobLinkModel.getJobLink(orig.job_url);
  if (!job) {
    const error = new Error('Job not found');
    error.status = 400;
    throw error;
  }
  const customers = listCustomers();
  const person = customers.find((p) => p.email === orig.email);
  if (!person) {
    const error = new Error('Customer not found');
    error.status = 400;
    throw error;
  }
  if (isWorkdayJob(job.url)) return startStageOne(user, { email: person.email, url: job.url });
  const questions = jobFieldModel.getJobFields(job.url);
  requireCompleteProfile(person);
  const flags = profileFlags(person.chrome_profile, person.email);
  if (applyRunModel.hasBusyRunForEmail(orig.email, { exceptId: orig.id }) || profileBrowserInUse(orig.email)) {
    throw Object.assign(new Error('Another application is running for this profile.'), { status: 409 });
  }
  const reusable = applyRunModel.reusableRunForEmail(orig.email);
  const retryBatchSession = reusable?.batch_session || (person.chrome_profile
    ? `apply-${Date.now()}-${safeEmail(orig.email)}`
    : `apply-${Date.now()}`);
  const run = applyRunModel.insertRun({
    job_url: orig.job_url,
    job_title: orig.job_title,
    company: orig.company,
    email: orig.email,
    name: orig.name,
    batch_session: retryBatchSession,
  });
  launchRun(run, job, person, questions || [], {
    batchSession: retryBatchSession,
    isFirst: !reusable,
    chromeProfileFlags: flags,
  }).catch(() => {});
  return run;
}
