import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { config } from '../config/index.js';
import { profileDir } from '../lib/files.js';
import * as dataService from './dataService.js';
import * as gmailProfileService from './gmailProfileService.js';

const runFile = promisify(execFile);
const phaseDir = path.join(config.projectRoot, 'codex', '2026-10-28-inbox-review-conversation-timeline');
// Sync and review use the same profile-scoped SQLite file. Keep operations for
// one account in order so the dashboard cannot read while an auto-sync is
// committing changes. Different customer accounts may still run independently.
const profileLocks = new Map();
const errorMessages = {
  authorization: 'Reconnect this Gmail account before syncing.',
  account_mismatch: 'Google returned a different Gmail account. Reconnect the correct customer account.',
  missing_scopes: 'This Gmail connection needs read permission.',
  rate_limit: 'Google is limiting requests. Please try again later.',
  history_page_limit: 'There are too many inbox changes for one update. Please try again.',
  initial_page_limit: 'The first inbox update exceeded its safe limit. Please try again.',
  malformed_message: 'A Gmail message could not be read safely. No inbox changes were saved.',
  provider_failure: 'Google Gmail could not be reached. Check the connection and try Sync inbox again.',
  transient: 'Google Gmail is temporarily unavailable. Please try Sync inbox again.',
};

function safeError(code) {
  const error = new Error(errorMessages[code] || 'Inbox review is temporarily unavailable. Please try again.');
  error.status = code === 'authorization' || code === 'missing_scopes' || code === 'account_mismatch' ? 409 : 502;
  return error;
}

async function runUnlocked(user, email, mode) {
  const profile = gmailProfileService.list(user, email)[0];
  if (mode === 'sync' && profile.state !== 'authorized') throw safeError('authorization');
  const owner = dataService.ownerPaths(profile.gmail_address);
  const database = path.join(owner.dir, 'gmail_inbox.sqlite3');
  const args = [
    '-m', 'gmail_inbox.cli', mode,
    '--profile-id', profile.profile_id,
    '--email', profile.gmail_address,
    '--db', database,
  ];
  if (mode === 'sync') {
    const token = path.join(profileDir(profile.gmail_address), 'gmail_token.json');
    if (!fs.existsSync(token)) throw safeError('authorization');
    args.push('--token', token);
  }
  const env = { ...process.env, PYTHONPATH: [phaseDir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) };
  let output;
  try {
    ({ stdout: output } = await runFile(config.python, args, {
      cwd: config.projectRoot, env, timeout: 180_000, maxBuffer: 4 * 1024 * 1024,
    }));
  } catch (runError) {
    let code = '';
    try { code = JSON.parse(String(runError.stdout || '').trim()).error || ''; } catch { /* Keep the response safe. */ }
    if (code === 'authorization') {
      gmailProfileService.markNeedsReconnect(user, email);
    }
    throw safeError(code);
  }
  try {
    const result = JSON.parse(output);
    if (result.error) throw safeError(result.error);
    if (result.profile_id !== profile.profile_id) throw safeError('account_mismatch');
    return result;
  } catch (error) {
    if (error.status) throw error;
    throw safeError('invalid_response');
  }
}

async function run(user, email, mode) {
  const key = String(email || '').trim().toLowerCase();
  const previous = profileLocks.get(key) || Promise.resolve();
  const current = previous.then(() => runUnlocked(user, email, mode));
  const settled = current.finally(() => {
    if (profileLocks.get(key) === settled) profileLocks.delete(key);
  });
  profileLocks.set(key, settled);
  return settled;
}

export const review = (user, email) => run(user, email, 'review');
export const sync = (user, email) => run(user, email, 'sync');
