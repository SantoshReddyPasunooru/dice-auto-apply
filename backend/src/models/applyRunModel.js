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
// 'paused' is the same idea but admin-initiated (see pauseRun). None of the three should
// block this customer's other runs from starting, resuming, or being promoted out of
// 'continuing' -- pausing one run is exactly how the queue is meant to move on to the next.
export function hasBusyRunForEmail(email, { resuming = false, exceptId = null } = {}) {
  return Boolean(getDb().prepare(
    `SELECT 1 FROM apply_runs WHERE email = ? AND id IS NOT ?
       AND status NOT IN ('queued', 'stopped', 'waiting', 'needs_input', 'error', 'paused', 'submitted')
       AND (? = 0 OR status != 'continuing') LIMIT 1`,
  ).get(email, exceptId, Number(resuming)));
}

export function reusableRunForEmail(email) {
  return getDb().prepare(
    `SELECT * FROM apply_runs WHERE email = ? AND status IN ('waiting', 'needs_input', 'paused')
       AND batch_session IS NOT NULL AND tab_index IS NOT NULL ORDER BY id DESC LIMIT 1`,
  ).get(email) || null;
}

export function hasOtherOpenRunInSession(run) {
  return Boolean(getDb().prepare(
    "SELECT 1 FROM apply_runs WHERE batch_session = ? AND id != ? AND status != 'stopped' LIMIT 1",
  ).get(run.batch_session, run.id));
}
