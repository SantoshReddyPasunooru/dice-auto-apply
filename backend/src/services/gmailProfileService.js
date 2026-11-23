import fs from 'node:fs';
import path from 'node:path';
import { profileDir } from '../lib/files.js';
import * as dataService from './dataService.js';
import * as profileService from './profileService.js';
import * as runService from './runService.js';

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function metadataPath(email) {
  return path.join(dataService.ownerPaths(email).dir, 'gmail_profile.json');
}

function tokenPath(email) {
  return path.join(profileDir(email), 'gmail_token.json');
}

function readMetadata(email) {
  const file = metadataPath(email);
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data === 'object') return data;
  } catch {
    return {};
  }
  return {};
}

function writeMetadata(email, data) {
  const file = metadataPath(email);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return data;
}

function safeTokenInfo(email) {
  try {
    const token = JSON.parse(fs.readFileSync(tokenPath(email), 'utf8'));
    if (!token || typeof token !== 'object') return null;
    return {
      scopes: Array.isArray(token.scopes) ? token.scopes : [],
      has_refresh_token: Boolean(token.refresh_token),
      reusable: Boolean(token.refresh_token && token.client_id && token.client_secret && token.token
        && Array.isArray(token.scopes) && token.scopes.some((scope) => String(scope).includes('gmail.'))),
    };
  } catch {
    return null;
  }
}

function hasToken(email) {
  return Boolean(safeTokenInfo(email)?.reusable);
}

function baseProfile(email) {
  const normalized = normalizeEmail(email);
  const customer = profileService.getProfile(normalized);
  const metadata = readMetadata(normalized);
  const tokenInfo = safeTokenInfo(normalized);
  const tokenExists = Boolean(tokenInfo?.reusable);
  const running = runService.isRunningFor(normalized, 'gmail_monitor');
  const output = runService.runOutput(normalized, 'gmail_monitor').map((entry) => String(entry.line || ''));
  const failed = output.some((line) => line.startsWith('Gmail authorization failed for ') || line.includes('auth error (attempt'));
  // The authorization log is process-local and disappears on restart. The
  // verified flow leaves a refreshable token on disk, which is the durable signal.
  const state = ['paused', 'revoked', 'disabled'].includes(metadata.state)
    ? metadata.state
    : tokenExists
    ? 'authorized'
    : metadata.state === 'authorized' ? 'revoked' : 'pending';
  return {
    profile_id: customer.profile_uid || customer.id || normalized,
    gmail_address: normalized,
    display_name: customer.name || normalized,
    state,
    granted_scopes: tokenExists ? tokenInfo.scopes : [],
    last_successful_check: metadata.last_successful_check || null,
    problem_code: tokenExists && state === 'authorized' ? null : metadata.problem_code || null,
    problem_summary: tokenExists && state === 'authorized'
      ? null
      : metadata.problem_summary || (metadata.state === 'pending' && !running && failed ? 'Gmail authorization failed. Check the server log and try again.' : null),
    has_credentials: tokenExists,
    authorization_in_progress: running,
  };
}

function save(email, changes = {}) {
  const current = readMetadata(email);
  const next = {
    ...current,
    ...changes,
    updated_at: new Date().toISOString(),
  };
  return writeMetadata(email, next);
}

function targetCustomer(user, email) {
  const target = profileService.resolveTargetEmail(user, email);
  if (!target || !target.includes('@')) {
    const error = new Error('Choose a customer Gmail address');
    error.status = 400;
    throw error;
  }
  const profile = profileService.getProfile(target);
  if (!profile?.id && !profile?.profile_uid) {
    const error = new Error('Customer profile was not found');
    error.status = 404;
    throw error;
  }
  return target;
}

export function list(user, requestedEmail) {
  if (user?.role === 'admin' && !requestedEmail) {
    return profileService.listCustomers().map((profile) => baseProfile(profile.email));
  }
  return [baseProfile(targetCustomer(user, requestedEmail))];
}

export function register(user, email) {
  const target = targetCustomer(user, email);
  const current = readMetadata(target);
  if (!current.created_at) current.created_at = new Date().toISOString();
  if (!current.state) current.state = hasToken(target) ? 'authorized' : 'pending';
  current.granted_scopes = current.granted_scopes || [];
  save(target, current);
  return baseProfile(target);
}

export function authorize(user, email) {
  const target = targetCustomer(user, email);
  const profile = baseProfile(target);
  if (profile.state === 'disabled') {
    const error = new Error('Enable this Gmail profile before connecting it');
    error.status = 409;
    throw error;
  }
  if (profile.state === 'paused') {
    const error = new Error('Resume this Gmail profile before connecting it');
    error.status = 409;
    throw error;
  }
  if (profile.state === 'authorized') return profile;
  if (profile.authorization_in_progress) return profile;
  runService.start('gmail_monitor', target, { authorize_only: true });
  save(target, { state: 'pending', problem_code: null, problem_summary: null });
  return baseProfile(target);
}

export function authorizationUrl(user, email) {
  const target = targetCustomer(user, email);
  const entries = runService.runOutput(target, 'gmail_monitor');
  const line = entries.map((item) => String(item.line || '')).find((value) => value.includes('GMAIL_AUTH_URL=')) || '';
  const match = line.match(/GMAIL_AUTH_URL=(https?:\/\/\S+)/);
  return { url: match?.[1] || '' };
}

export function refresh(user, email) {
  const target = targetCustomer(user, email);
  if (!hasToken(target)) {
    save(target, { state: 'revoked', problem_code: 'missing_credentials', problem_summary: 'Gmail authorization is missing' });
    return baseProfile(target);
  }
  save(target, {
    state: 'authorized',
    granted_scopes: safeTokenInfo(target).scopes,
    last_successful_check: new Date().toISOString(),
    problem_code: null,
    problem_summary: null,
  });
  return baseProfile(target);
}

export function markNeedsReconnect(user, email) {
  const target = targetCustomer(user, email);
  save(target, {
    state: 'revoked',
    granted_scopes: [],
    problem_code: 'authorization_required',
    problem_summary: 'Google authorization expired or was revoked. Reconnect Gmail.',
  });
  return baseProfile(target);
}

export function pause(user, email) {
  const target = targetCustomer(user, email);
  const profile = baseProfile(target);
  if (profile.state === 'disabled') {
    const error = new Error('Disabled profile cannot be paused');
    error.status = 409;
    throw error;
  }
  if (runService.isRunningFor(target, 'gmail_monitor')) runService.stop(target, 'gmail_monitor');
  save(target, { state: 'paused', problem_code: 'paused', problem_summary: 'Gmail access is paused' });
  return baseProfile(target);
}

export function resume(user, email) {
  const target = targetCustomer(user, email);
  if (!hasToken(target)) {
    save(target, { state: 'pending', problem_code: 'missing_credentials', problem_summary: 'Reconnect Gmail to resume access' });
    return baseProfile(target);
  }
  save(target, { state: 'authorized', problem_code: null, problem_summary: null, granted_scopes: safeTokenInfo(target).scopes });
  return baseProfile(target);
}

export function revoke(user, email) {
  const target = targetCustomer(user, email);
  if (runService.isRunningFor(target, 'gmail_monitor')) runService.stop(target, 'gmail_monitor');
  const token = tokenPath(target);
  if (fs.existsSync(token)) fs.unlinkSync(token);
  save(target, { state: 'revoked', granted_scopes: [], problem_code: 'revoked', problem_summary: 'Google authorization was revoked' });
  return baseProfile(target);
}

export function disable(user, email) {
  const target = targetCustomer(user, email);
  if (runService.isRunningFor(target, 'gmail_monitor')) runService.stop(target, 'gmail_monitor');
  const token = tokenPath(target);
  if (fs.existsSync(token)) fs.unlinkSync(token);
  save(target, { state: 'disabled', granted_scopes: [], problem_code: 'disabled', problem_summary: 'Gmail profile is disabled' });
  return baseProfile(target);
}

export function enable(user, email) {
  const target = targetCustomer(user, email);
  const profile = baseProfile(target);
  if (profile.state !== 'disabled') {
    const error = new Error('Only disabled profiles can be enabled');
    error.status = 409;
    throw error;
  }
  save(target, { state: 'pending', problem_code: null, problem_summary: null });
  return baseProfile(target);
}
