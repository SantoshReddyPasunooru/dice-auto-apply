import { applicationProofTab, applicationWasSubmitted, canCaptureSubmissionProof, confirmSubmissionWithVision, saveApplicationSubmissionProof, submissionProofSavedMessage } from './applicationSubmissionProof.js';
import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { getDb } from '../db/database.js';
import { listUnclosedRuns, updateRun } from '../models/applyRunModel.js';
import { monitorPath } from './stageOneMonitor.js';
import { registerApplicationWorker } from './applicationWorkerRegistry.js';

function db() {
  const database = getDb();
  database.exec('CREATE TABLE IF NOT EXISTS stage_one_monitor(run_id INTEGER PRIMARY KEY, captured_at TEXT, step TEXT, message TEXT)');
  database.exec('CREATE TABLE IF NOT EXISTS stage_one_capture_state(run_id INTEGER PRIMARY KEY, attempted_at TEXT,capture_ok INTEGER,host TEXT,actions TEXT)');
  return database;
}

// Read-only periodic screenshot for the legacy (non-Workday) apply flow: it gives every ATS
// the same "Latest screenshot" live status the Workday stage-one flow already has, without
// touching that flow's Workday-specific page-reading/recovery engine. It never clicks, fills,
// or decides anything -- only captures a frame of the run's own employer tab.
// forceConfirmed: true is the "I submitted this myself" button -- the admin is directly
// asserting it's done, so neither the text check nor the vision check gets a vote here;
// both exist only to INFER what a human already knows for certain in this path. Still
// takes a real screenshot of whatever the page looks like right now and saves it as proof,
// same as an automatically-detected confirmation would.
export async function captureRunScreenshot(run, runCli, { force = false, forceConfirmed = false } = {}) {
  let captured = false;
  let host = '';
  let confirmed = false;
  let proofSaved = false;
  try {
    const response = runCli([`-s=${run.batch_session}`, 'run-code', `async page => {
      // Identity comes from applicationProofTab's tag/index match, not from the tab's
      // current hostname -- some ATS flows (Paycor -> an employer's own branded career
      // page, for one) redirect this same tab to a different domain mid-application, and
      // a strict host check would make the screenshot (and recovery) permanently unable
      // to find its own tab again after that redirect.
      page = (${applicationProofTab.toString()})(page, ${Number(run.id)}, ${JSON.stringify(run.tab_index ?? null)});
      if (!page) throw new Error('No matching employer tab is available');
      // Backstop for a network-blocking route (installed by probeSubmit's validation
      // click) that failed to get cleaned up -- a run just sitting here waiting on a
      // human (reviewing the form, solving a captcha) should never have one active, and
      // a leftover block silently eats the real Submit click once they get to it. This
      // ticks every ~10s for the run's whole open life, so it clears any stuck block
      // well before a human finishes reviewing.
      await page.unroute('**/*').catch(() => {});
      const host = new URL(page.url()).hostname;
      const confirmed = ${forceConfirmed} || (${canCaptureSubmissionProof(run, { force })} && await (${applicationWasSubmitted.toString()})(page));
      const image = await page.screenshot({ type: 'png', fullPage: confirmed, scale: 'css', animations: 'disabled', mask: [page.locator('input,textarea,[contenteditable="true"]')], timeout: 5000 });
      return { image: image.toString('base64'), host, confirmed };
    }`]);
    const payload = JSON.parse(response.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1] || '{}');
    if (!payload.image || response.status !== 0) throw new Error('Screenshot not available');
    const file = monitorPath(run.id);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file + '.tmp', Buffer.from(payload.image, 'base64'), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    captured = true;
    host = payload.host || '';
    confirmed = forceConfirmed || (payload.confirmed === true && canCaptureSubmissionProof(run, { force }) && host === new URL(run.job_url).hostname);
    // Second, independent check against the actual screenshot -- the text check above can
    // be fooled by confirmation-sounding boilerplate that's present regardless of form
    // progress (confirmed live: Dayforce prints "Thank you for applying..." as permanent
    // footer text on every step). A no-op when no vision model is configured. Skipped
    // entirely for a direct human assertion -- there's nothing left to verify.
    if (confirmed && !forceConfirmed) confirmed = await confirmSubmissionWithVision({ image: payload.image, jobTitle: run.job_title, company: run.company });
    if (confirmed) {
      proofSaved = saveApplicationSubmissionProof(run, Buffer.from(payload.image, 'base64'), { force });
      // Done, same as an admin-stopped run -- moves it out of "Currently applying" into
      // "Previously applied" instead of leaving it sitting there under whatever status
      // (often 'error', from our own automation having given up before a human finished
      // it by hand) it happened to be in right before this screenshot confirmed it.
      if (run.status !== 'submitted') updateRun(run.id, { status: 'submitted' });
    }
  } catch (error) {
    if (error.code === 'BROWSER_BUSY') return { captured: false };
  }
  const message = confirmed
    ? (proofSaved ? submissionProofSavedMessage : 'Application confirmed. Screenshot save will retry.')
    : captured
    ? 'Live screenshot captured. Checking automatically for a submission confirmation.'
    : 'Could not capture the employer tab yet. Automatic filling continues; this updates again shortly.';
  db().prepare('INSERT INTO stage_one_capture_state(run_id,attempted_at,capture_ok,host,actions) VALUES (?,CURRENT_TIMESTAMP,?,?,?) ON CONFLICT(run_id) DO UPDATE SET attempted_at=CURRENT_TIMESTAMP,capture_ok=excluded.capture_ok,host=excluded.host,actions=excluded.actions').run(run.id, captured ? 1 : 0, host, '[]');
  db().prepare('INSERT INTO stage_one_monitor(run_id,captured_at,step,message) VALUES (?,CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE NULL END,?,?) ON CONFLICT(run_id) DO UPDATE SET captured_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE stage_one_monitor.captured_at END,step=excluded.step,message=excluded.message').run(run.id, captured ? 1 : 0, confirmed ? 'submitted' : 'unknown', message, captured ? 1 : 0);
  return { captured, message, confirmed };
}

export const runScreenshotWorkers = new Map();

export function ensureRunScreenshotMonitor(id) {
  if (runScreenshotWorkers.has(id)) return;
  const child = fork(new URL('./runScreenshotWorker.js', import.meta.url), [], { execArgv: [], detached: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, APPLY_RUN_WORKER: '1' } });
  runScreenshotWorkers.set(id, child);
  registerApplicationWorker(id, 'screenshot_monitor', child);
  child.once('exit', () => runScreenshotWorkers.delete(id));
  child.once('error', () => runScreenshotWorkers.delete(id));
  child.send({ id });
}

// This worker is forked with its own IPC channel to the main process -- it survives a
// server crash at the OS level (detached), but its own `process.on('disconnect', ...)`
// handler makes it exit itself the moment that channel breaks, which is exactly what
// happens on every backend restart (a code change under nodemon included). Nothing else
// ever notices it's gone, so a run stuck in "waiting"/"needs_input" silently stops getting
// fresh screenshots forever after that, even while the run itself is still very much alive
// in the customer's Chrome window. Re-ensure one for every still-open run on every boot.
export function reconcileScreenshotMonitors() {
  for (const run of listUnclosedRuns()) ensureRunScreenshotMonitor(run.id);
}
