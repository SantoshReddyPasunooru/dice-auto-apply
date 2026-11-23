import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { FEATURES, config } from '../config/index.js';
import * as runModel from '../models/runModel.js';
import * as linkedinService from './linkedinService.js';

const buffers = new Map();
const processes = new Map();
const events = new EventEmitter();
events.setMaxListeners(100);

function quote(value) {
  return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

function scopeKey(email, feature) {
  return `${String(email || '').toLowerCase()}::${feature}`;
}

function pushLog(email, feature, line) {
  const entry = { ts: new Date().toTimeString().slice(0, 8), line };
  const key = scopeKey(email, feature);
  const buffer = buffers.get(key) || [];
  buffers.set(key, buffer);
  buffer.push(entry);
  if (buffer.length > 500) buffer.shift();
  events.emit(key, entry);
  return entry;
}

function asList(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return String(value).split(',').map((item) => item.trim()).filter(Boolean);
}

export function buildCommand(feature, email, body) {
  const python = config.python;
  if (feature === 'gmail_monitor') {
    const cmd = [python, '-m', 'automation.gmail.monitor', '--profile', email];
    if (body.authorize_only) cmd.push('--authorize-only');
    return cmd;
  }
  if (feature === 'linkedin_outreach') {
    if (body.login) return [python, '-m', 'automation.linkedin.apply', '--profile', email, '--login'];
    const module = body.auto_apply ? 'automation.linkedin.apply' : 'automation.linkedin.outreach';
    const cmd = [python, '-m', module, '--profile', email];
    if (body.keywords) {
      cmd.push('--keywords', ...(body.auto_apply ? [body.keywords] : String(body.keywords).split(/\s+/).filter(Boolean)));
    }
    if (body.date && !body.auto_apply) cmd.push('--date', body.date);
    if (body.job_types && !body.auto_apply) cmd.push('--job-types', ...asList(body.job_types));
    if (body.target_roles && !body.auto_apply) cmd.push('--target-roles', ...asList(body.target_roles));
    if (body.experience_levels) cmd.push('--experience-levels', asList(body.experience_levels).join(','));
    if (body.locations && !body.auto_apply) cmd.push('--locations', ...asList(body.locations));
    return cmd;
  }
  if (feature === 'linkedin_apply') {
    const cmd = [python, '-m', 'automation.linkedin.apply', '--profile', email];
    if (body.login) cmd.push('--login');
    if (body.keywords) cmd.push('--keywords', body.keywords);
    if (body.experience_levels) cmd.push('--experience-levels', asList(body.experience_levels).join(','));
    if (body.max_required_years != null && body.max_required_years !== '') cmd.push('--max-required-years', String(body.max_required_years));
    return cmd;
  }
  if (feature === 'dice_apply') {
    if (body.login) return [python, '-m', 'automation.dice.main', '--login', '--profile', email];
    const cmd = [python, '-m', 'automation.dice.main', '--profile', email];
    if (body.query) cmd.push('--query', body.query);
    cmd.push('--date', body.date ? String(body.date) : 'ANY');
    if (body.easy_apply != null) cmd.push('--easy-apply', String(body.easy_apply).toLowerCase());
    if (body.experience_levels) cmd.push('--experience-levels', asList(body.experience_levels).join(','));
    if (body.max_required_years != null && body.max_required_years !== '') cmd.push('--max-required-years', String(body.max_required_years));
    if (body.exclude) cmd.push('--exclude', String(body.exclude));
    if (body.exclude_titles) cmd.push('--exclude-titles', String(body.exclude_titles));
    if (body.include_titles) cmd.push('--include-titles', String(body.include_titles));
    const workTypes = asList(body.work_types);
    if (workTypes.length) cmd.push('--work-types', workTypes.join(','));
    if (body.min_relevance != null && body.min_relevance !== '') cmd.push('--min-relevance', String(body.min_relevance));
    if (body.target_roles) cmd.push('--target-roles', String(body.target_roles));
    return cmd;
  }
  if (feature === 'handshake_apply') {
    const cmd = [python, '-m', 'automation.handshake.apply', '--profile', email];
    if (body.login) cmd.push('--login');
    if (body.keywords) cmd.push('--keywords', body.keywords);
    if (body.experience_levels) cmd.push('--experience-levels', asList(body.experience_levels).join(','));
    if (body.max_required_years != null && body.max_required_years !== '') cmd.push('--max-required-years', String(body.max_required_years));
    return cmd;
  }
  if (feature === 'companies_apply') {
    const companies = asList(body.companies);
    if (!companies.length) {
      const error = new Error('select at least one company');
      error.status = 400;
      throw error;
    }
    if (body.login) {
      if (companies.length !== 1) {
        const error = new Error('select one Workday company to connect');
        error.status = 400;
        throw error;
      }
      return [python, '-m', 'automation.company', '--company', companies[0], '--profile', email, '--setup-workday'];
    }
    const filterArgs = ['--profile', email];
    const keywords = String(body.keywords || '').trim();
    if (keywords && !body.all_roles) filterArgs.push('--keywords', keywords);
    else filterArgs.push('--all-roles');
    if (body.location) filterArgs.push('--location', String(body.location).trim());
    if (body.date) filterArgs.push('--posted-days', String(body.date).trim());
    const experience = asList(body.experience_levels).join(',') || String(body.experience || '').trim();
    if (experience) filterArgs.push('--experience', experience);
    if (body.max_required_years != null && body.max_required_years !== '') {
      filterArgs.push('--max-required-years', String(body.max_required_years));
    }
    if (companies.length === 1) return [python, '-m', 'automation.company', '--company', companies[0], ...filterArgs];
    const parts = companies.map((company) => [python, '-m', 'automation.company', '--company', company, ...filterArgs]
      .map(quote)
      .join(' '));
    return ['bash', '-c', parts.join(' && ')];
  }
  const error = new Error('unknown feature');
  error.status = 404;
  throw error;
}

export function isRunning(feature) {
  const proc = processes.get(feature);
  return Boolean(proc && proc.exitCode == null && proc.signalCode == null);
}

export function isRunningFor(profileEmail, feature) {
  const proc = processes.get(scopeKey(profileEmail, feature));
  return Boolean(proc && proc.exitCode == null && proc.signalCode == null);
}

export function processMap(profileEmail) {
  return Object.fromEntries(FEATURES.map((feature) => [feature, isRunningFor(profileEmail, feature)]));
}

export function logs(profileEmail, feature) {
  return buffers.get(scopeKey(profileEmail, feature)) || [];
}

export function subscribe(profileEmail, feature, listener) {
  const key = scopeKey(profileEmail, feature);
  events.on(key, listener);
  return () => events.off(key, listener);
}

export function appendLog(profileEmail, feature, line) {
  return pushLog(profileEmail, feature, line);
}

export function runOutput(profileEmail, feature) {
  return buffers.get(scopeKey(profileEmail, feature)) || [];
}

export function start(feature, email, body) {
  if (!FEATURES.includes(feature)) {
    const error = new Error('unknown feature');
    error.status = 404;
    throw error;
  }
  if (feature === 'linkedin_outreach') linkedinService.saveRunConfig(email, body);
  if (feature === 'dice_apply' || feature === 'companies_apply') linkedinService.saveExperience(email, body);
  if (isRunningFor(email, feature)) {
    const error = new Error('already running');
    error.status = 409;
    throw error;
  }
  const command = buildCommand(feature, email, body || {});
  const child = spawn(command[0], command.slice(1), {
    cwd: config.projectRoot,
    env: { ...process.env, PYTHONUNBUFFERED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const key = scopeKey(email, feature);
  buffers.set(key, []);
  processes.set(key, child);
  const runId = runModel.insertRun({
    feature,
    profileEmail: email,
    pid: child.pid,
    command: command.join(' '),
    startedAt: new Date().toISOString(),
  });
  const pendingOutput = { stdout: '', stderr: '' };
  const consume = (stream) => (chunk) => {
    pendingOutput[stream] += chunk.toString();
    const lines = pendingOutput[stream].split(/\r?\n/);
    pendingOutput[stream] = lines.pop();
    for (const line of lines) {
      if (line) pushLog(email, feature, line);
    }
  };
  child.stdout.on('data', consume('stdout'));
  child.stderr.on('data', consume('stderr'));
  let settled = false;
  const finish = (status, line) => {
    if (settled) return;
    settled = true;
    for (const remaining of Object.values(pendingOutput)) {
      if (remaining) pushLog(email, feature, remaining);
    }
    if (processes.get(key) === child) processes.delete(key);
    runModel.finishRun(runId, status, new Date().toISOString());
    if (line) pushLog(email, feature, line);
    pushLog(email, feature, '__PROCESS_ENDED__');
  };
  child.on('error', (error) => finish('failed', `error: ${error.message}`));
  child.on('close', (code) => finish(code === 0 ? 'finished' : 'failed'));
  pushLog(email, feature, `▶ Started PID ${child.pid}  [${command.join(' ')}]`);
  return { ok: true, pid: child.pid };
}

export function stop(profileEmail, feature) {
  const key = scopeKey(profileEmail, feature);
  const child = processes.get(key);
  if (!child || !isRunningFor(profileEmail, feature)) {
    const error = new Error('not running');
    error.status = 409;
    throw error;
  }
  child.kill('SIGTERM');
  pushLog(profileEmail, feature, '■ Process terminated by user');
  return { ok: true };
}

export async function ollamaStatus() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1000);
  try {
    await fetch('http://127.0.0.1:11434', { signal: controller.signal });
    return 'running';
  } catch {
    return 'offline';
  } finally {
    clearTimeout(timer);
  }
}
