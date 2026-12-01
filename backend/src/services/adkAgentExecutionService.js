import { randomUUID } from 'node:crypto';
import { getDb } from '../db/database.js';
import * as profileModel from '../models/profileModel.js';

const STATES = new Set(['planning', 'awaiting_approval', 'running', 'paused', 'completed', 'failed', 'cancelled']);
const TERMINAL = new Set(['completed', 'failed', 'cancelled']);
const HIGH_RISK_ACTION = /(submit|send|credential|destructive|browser[._-]?mutation)/i;

function ensureSchema() {
  getDb().exec(`
    CREATE TABLE IF NOT EXISTS adk_agent_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT NOT NULL UNIQUE,
      profile_id INTEGER NOT NULL,
      profile_email TEXT NOT NULL,
      goal TEXT NOT NULL,
      job_url TEXT,
      mode TEXT NOT NULL DEFAULT 'shadow',
      phase TEXT NOT NULL DEFAULT 'intake',
      status TEXT NOT NULL DEFAULT 'planning',
      approval_required INTEGER NOT NULL DEFAULT 0,
      approved_at TEXT,
      verified_at TEXT,
      error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS adk_agent_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (run_id) REFERENCES adk_agent_runs(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_adk_agent_runs_profile ON adk_agent_runs(profile_id, id);
    CREATE INDEX IF NOT EXISTS idx_adk_agent_events_run ON adk_agent_events(run_id, id);
  `);
}

function safePayload(payload = {}) {
  const secret = /(password|secret|token|api[_-]?key|authorization|cookie|credential)/i;
  return Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, secret.test(key) ? '[REDACTED]' : value]));
}

function now() { return new Date().toISOString(); }

function assertOwner(run, email) {
  if (!run || String(run.profile_email).toLowerCase() !== String(email).toLowerCase()) {
    const error = new Error('Agent run not found');
    error.status = 404;
    throw error;
  }
}

function readRun(id) {
  ensureSchema();
  const run = getDb().prepare('SELECT * FROM adk_agent_runs WHERE id = ?').get(Number(id));
  if (!run) return null;
  return {
    ...run,
    approval_required: Boolean(run.approval_required),
    events: getDb().prepare('SELECT id, event_type, payload_json, created_at FROM adk_agent_events WHERE run_id = ? ORDER BY id').all(run.id)
      .map((event) => ({ ...event, payload: JSON.parse(event.payload_json) })),
  };
}

function event(runId, type, payload = {}) {
  getDb().prepare('INSERT INTO adk_agent_events (run_id, event_type, payload_json) VALUES (?, ?, ?)')
    .run(runId, type, JSON.stringify(safePayload(payload)));
}

function update(id, fields) {
  const entries = Object.entries(fields);
  const assignments = entries.map(([key]) => `${key} = ?`).join(', ');
  getDb().prepare(`UPDATE adk_agent_runs SET ${assignments}, updated_at = ? WHERE id = ?`)
    .run(...entries.map(([, value]) => value), now(), Number(id));
}

export function createAgentRun({ profileEmail, goal, jobUrl = null, mode = 'shadow' } = {}) {
  ensureSchema();
  const email = String(profileEmail || '').trim().toLowerCase();
  const text = String(goal || '').trim();
  if (!email || !text) {
    const error = new Error('profileEmail and goal are required');
    error.status = 400;
    throw error;
  }
  if (!['shadow', 'active', 'off'].includes(mode)) {
    const error = new Error('mode must be shadow, active, or off');
    error.status = 400;
    throw error;
  }
  const profileId = profileModel.getProfileId(email);
  if (!profileId) {
    const error = new Error('Profile not found');
    error.status = 404;
    throw error;
  }
  const requestId = `adk_${randomUUID()}`;
  const result = getDb().prepare(`INSERT INTO adk_agent_runs (request_id, profile_id, profile_email, goal, job_url, mode) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(requestId, profileId, email, text, jobUrl ? String(jobUrl) : null, mode);
  event(result.lastInsertRowid, 'run.created', { request_id: requestId, profile_id: profileId, job_url: jobUrl, mode });
  return readRun(result.lastInsertRowid);
}

export function getAgentRun(id, profileEmail) {
  const run = readRun(id);
  assertOwner(run, profileEmail);
  return run;
}

export function listAgentRuns(profileEmail, limit = 50) {
  ensureSchema();
  const profileId = profileModel.getProfileId(profileEmail);
  if (!profileId) return [];
  return getDb().prepare('SELECT * FROM adk_agent_runs WHERE profile_id = ? ORDER BY id DESC LIMIT ?').all(profileId, Math.min(100, Math.max(1, Number(limit) || 50)));
}

export function requestApproval(id, profileEmail, action) {
  const run = getAgentRun(id, profileEmail);
  if (TERMINAL.has(run.status)) throw Object.assign(new Error('Terminal agent runs cannot request approval'), { status: 409 });
  update(run.id, { status: 'awaiting_approval', approval_required: 1, phase: 'approval' });
  event(run.id, 'approval.requested', { action: String(action || 'guarded_action').slice(0, 120) });
  return readRun(run.id);
}

export function approveAgentRun(id, profileEmail, action) {
  const run = getAgentRun(id, profileEmail);
  if (run.status !== 'awaiting_approval') throw Object.assign(new Error('Agent run is not awaiting approval'), { status: 409 });
  if (HIGH_RISK_ACTION.test(String(action || '')) && run.mode !== 'active') {
    throw Object.assign(new Error('High-impact actions require active agent mode'), { status: 409 });
  }
  update(run.id, { status: 'running', approved_at: now(), phase: 'execution' });
  event(run.id, 'approval.granted', { action: String(action || 'guarded_action').slice(0, 120) });
  return readRun(run.id);
}

export function recordVerification(id, profileEmail, evidence = {}) {
  const run = getAgentRun(id, profileEmail);
  if (TERMINAL.has(run.status)) throw Object.assign(new Error('Terminal agent runs cannot be verified'), { status: 409 });
  update(run.id, { verified_at: now(), phase: 'verification' });
  event(run.id, 'verification.recorded', safePayload(evidence));
  return readRun(run.id);
}

export function completeAgentRun(id, profileEmail, summary = {}) {
  const run = getAgentRun(id, profileEmail);
  if (!run.verified_at) throw Object.assign(new Error('Independent verification is required before completion'), { status: 409 });
  update(run.id, { status: 'completed', phase: 'complete' });
  event(run.id, 'run.completed', safePayload(summary));
  return readRun(run.id);
}

export function pauseAgentRun(id, profileEmail) {
  const run = getAgentRun(id, profileEmail);
  if (TERMINAL.has(run.status)) throw Object.assign(new Error('Terminal agent runs cannot be paused'), { status: 409 });
  update(run.id, { status: 'paused', phase: 'paused' });
  event(run.id, 'run.paused');
  return readRun(run.id);
}

export function resumeAgentRun(id, profileEmail) {
  const run = getAgentRun(id, profileEmail);
  if (run.status !== 'paused') throw Object.assign(new Error('Only paused agent runs can resume'), { status: 409 });
  update(run.id, { status: run.approved_at ? 'running' : 'planning', phase: run.approved_at ? 'execution' : 'planning' });
  event(run.id, 'run.resumed');
  return readRun(run.id);
}

export function cancelAgentRun(id, profileEmail, reason = 'cancelled by user') {
  const run = getAgentRun(id, profileEmail);
  if (TERMINAL.has(run.status)) return run;
  update(run.id, { status: 'cancelled', phase: 'cancelled', error: String(reason).slice(0, 500) });
  event(run.id, 'run.cancelled', { reason: String(reason).slice(0, 500) });
  return readRun(run.id);
}
