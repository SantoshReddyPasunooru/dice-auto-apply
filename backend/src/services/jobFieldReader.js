import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config } from '../config/index.js';
import { detectPageType } from './credentialAuthService.js';
import { extractQuestions } from './formQuestions.js';
import { closeHeadedSession, openHeaded, snapshotFormPage } from './playwrightCli.js';

const SKIP_TITLE = /^(apply for this job|application|job application|apply now|create a job alert)$/i;
const SKIP_BODY = /equal employment|equal opportunity employer|decline to answer|accepted file types|create a job alert|indicates a required field|privacy policy|cookie policy|autofill my application|interested in building your career/i;

// Best-effort 10 s cap per playwright-cli call — mirrors the legacy Python
// _wd_wait_ready pattern: "Workday never truly goes idle; continue after
// best-effort wait".  Killing playwright-cli after 10 s is safe because the
// daemon process keeps running; the next call reconnects to the same session.
function quickRun(args) {
  const result = spawnSync('playwright-cli', args, {
    cwd: config.projectRoot,
    encoding: 'utf8',
    timeout: 10000,
  });
  return {
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    status: result.status,
    error: result.error,
  };
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function publicQuestions(snapshot) {
  return extractQuestions(snapshot).map((row) => ({
    label: row.label,
    role: row.role,
    required: Boolean(row.required) || /resume|cv/i.test(row.label || ''),
    options: Array.isArray(row.options) ? row.options.slice(0, 40) : [],
  }));
}

export function relatedPostingUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const board = parsed.searchParams.get('for');
    const token = parsed.searchParams.get('token') || parsed.searchParams.get('gh_jid');
    if (/greenhouse\.io/i.test(parsed.hostname) && board && token && /job_app|embed/i.test(parsed.pathname)) {
      return `https://job-boards.greenhouse.io/${encodeURIComponent(board)}/jobs/${encodeURIComponent(token)}`;
    }
  } catch {
    return '';
  }
  return '';
}

function snapshotBits(snapshot) {
  const bits = [];
  for (const raw of String(snapshot || '').split('\n')) {
    const heading = raw.match(/heading "([^"]+)"/i);
    if (heading) {
      bits.push({ kind: 'heading', text: heading[1].trim() });
      continue;
    }
    const named = raw.match(/^\s*- name:\s*(.+)$/);
    if (named) {
      bits.push({ kind: 'name', text: named[1].trim() });
      continue;
    }
    const body = raw.match(/^\s*- (?:paragraph|listitem)\b.*?:\s*(.*)$/);
    if (body) {
      let text = body[1].trim();
      if (text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1);
      if (text) bits.push({ kind: 'body', text });
    }
  }
  return bits;
}

export function extractPostingFromSnapshot(snapshot = '', fallbackTitle = '') {
  const bits = snapshotBits(snapshot);
  const questionLabels = new Set(extractQuestions(snapshot).map((row) => row.label));
  const titleBit = bits.find((row) => (
    (row.kind === 'heading' || row.kind === 'name')
    && row.text.length > 3
    && row.text.length < 90
    && !SKIP_TITLE.test(row.text)
    && !questionLabels.has(row.text)
    && !/^https?:/i.test(row.text)
  ));
  const title = titleBit?.text || fallbackTitle || '';
  const description = bits
    .filter((row) => row.kind !== 'heading' && row.text !== title)
    .map((row) => row.text)
    .filter((text) => text.length >= 40 && !questionLabels.has(text) && !SKIP_BODY.test(text))
    .join('\n\n');
  return {
    title: title && !SKIP_TITLE.test(title) ? title : (fallbackTitle && !SKIP_TITLE.test(fallbackTitle) ? fallbackTitle : ''),
    description,
  };
}

function snapshotText({ session, run }) {
  const result = run(session ? [`-s=${session}`, 'snapshot'] : ['snapshot']);
  const stdout = String(result?.stdout || '');
  const marked = stdout.match(/\[Snapshot\]\(([^)]+)\)/);
  if (marked) {
    const file = marked[1].startsWith('/') ? marked[1] : path.join(config.projectRoot, marked[1]);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  }
  return stdout;
}

function withListingDescription({ session, run, url, posting }) {
  if (String(posting.description || '').trim()) return posting;
  const listing = relatedPostingUrl(url);
  if (!listing) return posting;
  run([`-s=${session}`, 'goto', listing]);
  sleep(1000);
  const extra = extractPostingFromSnapshot(snapshotText({ session, run }), posting.title || '');
  return {
    title: extra.title || posting.title,
    description: extra.description || posting.description,
  };
}

// Ordered list of gate-page button labels that appear after clicking Apply on
// Workday (and occasionally other ATS systems).  We try them in priority order:
// guest/anonymous paths first so we don't accidentally sign in as an account
// we haven't provisioned yet.
const GATE_BUTTONS = [
  { label: 'Apply Manually',          pattern: /button "Apply Manually"/i },
  { label: 'Continue as Guest',       pattern: /button "Continue as Guest"/i },
  { label: 'Apply for this position', pattern: /"Apply for this position"/i },
  { label: 'Apply Now',               pattern: /button "Apply Now"/i },
  // "Continue as <Name>" — Workday's authenticated fast-path; match the prefix
  { label: null,                      pattern: /button "(Continue as [^"]+)"/i },
  { label: 'Continue',                pattern: /button "Continue" \[ref=/i },
];

export function pickGateButton(tree) {
  for (const { label, pattern } of GATE_BUTTONS) {
    const m = String(tree || '').match(pattern);
    if (m) return label || m[1]; // m[1] captures the full "Continue as …" text
  }
  return null;
}

// Ordered list of apply-button labels that appear on job description pages
// (before any Apply click has been made).  More specific patterns come first.
// "Apply Manually" is intentionally excluded — that is a gate-page button.
const APPLY_BUTTONS = [
  { pattern: /(?:button|link) "(Apply)" \[ref=/i },
  { pattern: /(?:button|link) "(Apply Now)" \[ref=/i },
  // Generic "Apply <anything>" that is not "Apply Manually"
  { pattern: /(?:button|link) "(Apply(?! Manually)[^"]{0,40})" \[ref=/i },
];

export function pickApplyButton(tree) {
  for (const { pattern } of APPLY_BUTTONS) {
    const m = String(tree || '').match(pattern);
    if (m) return m[1];
  }
  return null;
}

function readQuestions({ session, run, url }) {
  // 45 s gives enough headroom after the initial sleep in readJobFormQuestions.
  const deadline = Date.now() + 45000;
  let clickedApply = false;
  let clickedGate  = false;
  let lastSnapshot = '';
  let lastTitle = '';
  while (Date.now() < deadline) {
    const page = snapshotFormPage({ session, run, jobUrl: url });
    lastSnapshot = page.snapshot || lastSnapshot;
    lastTitle = page.title || lastTitle;
    const questions = publicQuestions(page.snapshot || '');
    if (questions.length) {
      const posting = withListingDescription({
        session,
        run,
        url,
        posting: extractPostingFromSnapshot(page.snapshot || '', page.title || ''),
      });
      return { questions, title: posting.title, description: posting.description };
    }
    // Past the Apply click with no recognized guest-apply gate button and no
    // application fields: this employer requires an account before showing
    // the form. Stop polling here instead of burning the full timeout --
    // the apply run itself knows how to sign up/log in and will pause for
    // review there, same as it already does mid-fill.
    if (clickedApply) {
      const pageType = detectPageType(page.snapshot || '');
      if (pageType === 'signup' || pageType === 'login') {
        const posting = extractPostingFromSnapshot(page.snapshot || '', page.title || '');
        return { questions: [], title: posting.title, description: posting.description, gated: pageType };
      }
    }
    if (!clickedApply) {
      const loaded = /heading "|button "|link "|textbox "/i.test(page.snapshot || '');
      if (loaded) {
        // Use the actual button label from the snapshot instead of hardcoding
        // "Apply" — Workday and others sometimes label it "Apply Now" etc.
        const applyBtn = pickApplyButton(page.snapshot || '') || 'Apply';
        run([`-s=${session}`, 'click', applyBtn]);
        clickedApply = true;
        sleep(2000); // Workday SPA needs ~2 s to render the gate page
      }
    } else if (!clickedGate) {
      // Gate page detected (Workday or similar): click the guest/anonymous path.
      const gateButton = pickGateButton(page.snapshot || '');
      if (gateButton) {
        run([`-s=${session}`, 'click', gateButton]);
        clickedGate = true;
        sleep(2000); // Workday SPA takes ~2 s to render the form after gate click
      }
    }
    sleep(500);
  }
  // Timed out without ever finding application fields -- rather than refuse
  // the whole job, mark it the same way as a detected login/signup wall: no
  // pre-read questions, but still pickable. The apply run itself re-reads
  // the live page before filling, so this is just a slower path in, not a
  // dead end.
  const posting = extractPostingFromSnapshot(lastSnapshot, lastTitle);
  return { questions: [], title: posting.title, description: posting.description, gated: 'unreadable' };
}

export function readJobFormQuestions(url, { run } = {}) {
  const session = `job-fields-${Date.now()}`;
  const exec = run || quickRun;
  try {
    if (run) exec([`-s=${session}`, 'open', url, '--headed']);
    else {
      openHeaded(url, { session });
      // Workday and other JS-heavy SPAs fire several XHR API calls immediately
      // after the page loads.  playwright-cli snapshot waits for the network to
      // go idle before capturing the ARIA tree, so if we poll too early the
      // first snapshot lands in a brief pre-XHR idle window and returns an
      // empty tree (React not yet rendered).  The second snapshot (inside
      // snapshotFormPage's tab-switch loop) then blocks for the entire
      // remaining XHR burst — easily 25–30 s — consuming the whole deadline.
      //
      // Sleeping here lets the SPA complete its initial network activity and
      // render fully, so ALL subsequent snapshots are fast.
      sleep(5000);
    }
    const posting = readQuestions({ session, run: exec, url });
    if (!posting.questions.length && !posting.gated) {
      const error = new Error('Could not read this job. Try again.');
      error.status = 400;
      throw error;
    }
    return posting;
  } finally {
    closeHeadedSession({ session, run: exec });
  }
}
