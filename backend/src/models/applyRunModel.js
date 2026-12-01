import {recordTimingState} from '../services/applicationPerformance.js';
import { getDb } from '../db/database.js';

function localDay(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function insertRun({ job_url, job_title, company, email, name, batch_session } = {}) {
  const db = getDb();
  db.prepare(`
    INSERT INTO apply_runs (job_url, job_title, company, email, name, batch_session, status, started_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'opening', datetime('now', 'localtime'), datetime('now', 'localtime'))
  `).run(job_url, job_title || '', company || '', email, name || '', batch_session || null);
  const id = db.prepare('SELECT last_insert_rowid() AS id').get().id;
  const session_id = `run-${id}`;
  db.prepare('UPDATE apply_runs SET session_id = ? WHERE id = ?').run(session_id, id);
  recordTimingState(Number(id),'opening');
  return getRunById(id);
}

// A placeholder for a job this customer can't start yet because they're already applying
// somewhere else. No batch_session, no browser, no worker -- just a record of "next in line."
export function insertQueuedRun({ job_url, job_title, company, email, name } = {}) {
  const db = getDb();
  db.prepare(`
    INSERT INTO apply_runs (job_url, job_title, company, email, name, status, started_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'queued', datetime('now', 'localtime'), datetime('now', 'localtime'))
  `).run(job_url, job_title || '', company || '', email, name || '');
  const id = db.prepare('SELECT last_insert_rowid() AS id').get().id;
  const session_id = `run-${id}`;
  db.prepare('UPDATE apply_runs SET session_id = ? WHERE id = ?').run(session_id, id);
  return getRunById(id);
}

export function updateRun(id, { status, error, tab_index, fill_passes, leftover_fields, batch_session, page_url, page_attempts } = {}) {
  const updates = ["updated_at = datetime('now', 'localtime')"];
  const params = [];
  if (status !== undefined) { updates.push('status = ?'); params.push(status); }
  if (error !== undefined) { updates.push('error = ?'); params.push(error || null); }
  if (tab_index !== undefined) { updates.push('tab_index = ?'); params.push(tab_index); }
  if (fill_passes !== undefined) { updates.push('fill_passes = ?'); params.push(fill_passes); }
  if (leftover_fields !== undefined) { updates.push('leftover_fields = ?'); params.push(leftover_fields); }
  if (batch_session !== undefined) { updates.push('batch_session = ?'); params.push(batch_session); }
  if (page_url !== undefined) { updates.push('page_url = ?'); params.push(page_url); }
  if (page_attempts !== undefined) { updates.push('page_attempts = ?'); params.push(page_attempts); }
  params.push(id);
  getDb().prepare(`UPDATE apply_runs SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  if(status!==undefined)recordTimingState(Number(id),status);
}

export function deleteRun(id) {
  getDb().prepare('DELETE FROM apply_runs WHERE id = ?').run(id);
}

// "Clear all" on the Dashboard -- hides every run for this customer from the Dashboard's
// own lists (see dashboardRuns' use of this flag) without touching the row itself, so
// Reports' daily submission counts and all background automation (queue promotion,
// pause/resume, screenshot capture) keep seeing every run exactly as before.
export function hideAllRunsForEmail(email) {
  return getDb().prepare(
    "UPDATE apply_runs SET dashboard_hidden = 1 WHERE email = ? AND dashboard_hidden = 0",
  ).run(email).changes;
}

export function getRunById(id) {
  return getDb().prepare('SELECT * FROM apply_runs WHERE id = ?').get(id) || null;
}

export function getRunBySession(session_id) {
  return getDb().prepare('SELECT * FROM apply_runs WHERE session_id = ?').get(session_id) || null;
}

export function listRuns({ job_url, date } = {}) {
  const wanted = String(date || '').trim() || localDay();
  if (job_url) {
    return getDb().prepare(`
      SELECT * FROM apply_runs
      WHERE job_url = ? AND substr(started_at, 1, 10) = ?
      ORDER BY started_at DESC, id DESC
    `).all(job_url, wanted);
  }
  return getDb().prepare(`
    SELECT * FROM apply_runs
    WHERE substr(started_at, 1, 10) = ?
    ORDER BY started_at DESC, id DESC
  `).all(wanted);
}

export function listActiveRuns() {
  return getDb().prepare(`
    SELECT * FROM apply_runs WHERE status IN ('opening', 'filling', 'waiting')
  `).all();
}

// 'submitted' is set once a screenshot capture (automatic or the manual button) confirms
// a real "application submitted" page -- from that point the job is done, same as an
// admin-stopped one, so it belongs in "Previously applied" too, not "Currently applying".
export function listUnclosedRuns() {
  return getDb().prepare("SELECT * FROM apply_runs WHERE status NOT IN ('stopped', 'submitted') AND batch_session IS NOT NULL ORDER BY id DESC").all();
}

export function listClosedRuns(limit = 200) {
  return getDb().prepare("SELECT * FROM apply_runs WHERE status IN ('stopped', 'submitted') AND batch_session IS NOT NULL ORDER BY id DESC LIMIT ?").all(limit);
}

export function listQueuedRuns() {
  return getDb().prepare("SELECT * FROM apply_runs WHERE status = 'queued' ORDER BY id ASC").all();
}

export function listRunsByStatus(status) {
  return getDb().prepare('SELECT * FROM apply_runs WHERE status = ?').all(status);
}

// Continuations take priority over fresh jobs, but wait for the active driver.
// 'error' and 'needs_input' are paused-for-recovery, not actively driving the browser;
// 'needs_signup' is the same idea for a Workday run stuck on employer account creation --
// Dashboard already groups it under "Input needed" right alongside 'needs_input' (same
// PAUSABLE_STATUSES/RESUMABLE_STATUSES treatment elsewhere), but this check disagreed and
// counted it as busy. Confirmed live: a single Workday run left at 'needs_signup' froze
// this customer's ENTIRE queue -- Workday and non-Workday jobs alike, since every call
// site here gates promotion the same way -- forever, since nothing about a human eventually
// reviewing that job ever changes this check's answer; 'paused' is the same idea but
// admin-initiated (see pauseRun). None of the four should block this customer's other runs
// from starting, resuming, or being promoted out of 'continuing' -- pausing one run is
// exactly how the queue is meant to move on to the next.
export function hasBusyRunForEmail(email, { resuming = false, exceptId = null } = {}) {
  return Boolean(getDb().prepare(
    `SELECT 1 FROM apply_runs WHERE email = ? AND id IS NOT ?
       AND status NOT IN ('queued', 'stopped', 'waiting', 'needs_input', 'needs_signup', 'error', 'paused', 'submitted')
       AND (? = 0 OR status != 'continuing') LIMIT 1`,
  ).get(email, exceptId, Number(resuming)));
}

export function reusableRunForEmail(email) {
  return getDb().prepare(
    `SELECT * FROM apply_runs WHERE email = ? AND
       (status IN ('waiting', 'needs_input', 'needs_signup', 'paused') OR (status = 'error' AND batch_session LIKE 'stage1-%'))
       AND batch_session IS NOT NULL AND tab_index IS NOT NULL ORDER BY id DESC LIMIT 1`,
  ).get(email) || null;
}

export function hasOtherOpenRunInSession(run) {
  return Boolean(getDb().prepare(
    "SELECT 1 FROM apply_runs WHERE batch_session = ? AND id != ? AND status != 'stopped' LIMIT 1",
  ).get(run.batch_session, run.id));
}

// Daily report: every job actually submitted for this customer on one calendar day.
// job_links is a LEFT JOIN -- a job applied to straight from a pasted link (never saved
// to the catalog) still has every other column, just no posted_date. updated_at is the
// only timestamp apply_runs has for "when this happened"; for a 'submitted' row nothing
// touches it again afterward, so it reliably marks the submission moment.
export function listSubmittedRunsForDate(email, date) {
  return getDb().prepare(`
    SELECT ar.id, ar.job_title, ar.company, ar.job_url, ar.updated_at,
           jl.posted_date AS posted_date,
           asp.screenshot_path AS screenshot_path
    FROM apply_runs ar
    LEFT JOIN job_links jl ON jl.url = ar.job_url
    LEFT JOIN application_submission_proofs asp ON asp.run_id = ar.id
    WHERE ar.email = ? AND ar.status = 'submitted' AND date(ar.updated_at) = ?
    ORDER BY ar.updated_at ASC
  `).all(email, date);
}

export function getProofScreenshotPath(runId) {
  return getDb().prepare('SELECT screenshot_path FROM application_submission_proofs WHERE run_id = ?').get(runId)?.screenshot_path || null;
}
