import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import * as workflowModel from '../models/workflowModel.js';
import { config } from '../config/index.js';

export function saveFamily(input) {
  return workflowModel.upsertFamily(input);
}

export function saveThread(input) {
  return workflowModel.upsertThread(input);
}

export function watchedCompanies(profileId) {
  return workflowModel.watchedCompanies(profileId);
}

export function summarizeThread(thread) {
  if (!thread) return 'No apply has been started for this company yet.';
  if (thread.status === 'recording') return 'Fill the live job page. We are recording your answers.';
  if (thread.status === 'recorded') return 'Playbook saved with profile placeholders. Replay other profiles next.';
  if (thread.status === 'paused' && thread.current_step === 'hitl') {
    return thread.error_text
      ? `Fix this apply error, then continue: ${thread.error_text}`
      : 'A job question is missing. Answer it here, then continue.';
  }
  if (thread.status === 'paused') return 'Waiting for you to edit the playbook and press Run.';
  if (thread.status === 'running' && thread.mode === 'replay') return 'Applying now — local LLM is following the playbook.';
  if (thread.status === 'running') return 'Headed browser should be on the apply page.';
  if (thread.status === 'applied') {
    return thread.playbook_text?.includes('{{profile.')
      ? 'Teacher apply recorded. Playbook is ready for other profiles.'
      : 'Application submitted.';
  }
  if (thread.status === 'failed') {
    return thread.error_text || 'Could not start this apply.';
  }
  if (thread.status === 'skipped') return thread.error_text || 'Skipped — profile is missing a required field.';
  return `Status: ${thread.status}`;
}

export function nextAction(thread) {
  if (!thread) return 'Start a company apply to see status here.';
  if (thread.status === 'recording') return 'Fill and submit the form in the headed window, or press Stop recording.';
  if (thread.status === 'recorded' || (thread.current_step === 'playbook' && thread.playbook_text)) {
    return 'Replay the playbook for the other selected profiles.';
  }
  if (thread.status === 'paused' && thread.current_step === 'hitl') {
    return thread.error_text
      ? 'Fix it in the headed form or answer here, then continue.'
      : 'Fill the missing question, then continue.';
  }
  if (thread.status === 'paused') return 'Edit the playbook below, then press Run.';
  if (thread.status === 'running') return 'Open headed if the apply window is not visible, then continue from the playbook.';
  if (thread.status === 'applied') return 'Nothing to do for this profile.';
  if (thread.status === 'failed') return 'Check the error, then start this job again.';
  return '';
}

export function companyDetail(companyName, profileId) {
  const latest = workflowModel.latestThread(companyName, profileId);
  return {
    company: companyName,
    families: workflowModel.listFamilies(companyName),
    paused: workflowModel.pausedThread(companyName, profileId),
    latest,
    threads: workflowModel.listThreads(companyName, profileId),
    summary: summarizeThread(latest),
    next_action: nextAction(latest),
  };
}

export function savePlaybook(companyName, threadId, playbookText, profileId) {
  const thread = workflowModel.getThread(threadId);
  if (!thread || thread.company_name !== companyName || thread.profile_id !== profileId) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  const updated = workflowModel.updateThreadPlaybook(threadId, playbookText);
  if (updated.playbook_path) {
    fs.mkdirSync(path.dirname(updated.playbook_path), { recursive: true });
    fs.writeFileSync(updated.playbook_path, playbookText);
  }
  return updated;
}

export function resumeThread(companyName, threadId, profileId) {
  const thread = workflowModel.getThread(threadId);
  if (!thread || thread.company_name !== companyName || thread.profile_id !== profileId) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  return workflowModel.updateThreadStatus(threadId, 'running');
}

export function createStopSignal(threadId) {
  const signalPath = path.join(config.dataDir, `workflow-stop-${threadId}`);
  fs.writeFileSync(signalPath, '1');
}

export function uploadResumeToSession(threadId, resumePath) {
  execFileSync('playwright-cli', [`-s=${threadId}`, 'upload', resumePath], {
    cwd: config.projectRoot,
    timeout: 12000,
    stdio: 'ignore',
  });
}

/**
 * Spawn Python to open jobUrl headlessly and return plain text (no LLM).
 * Returns a Promise<{status, url, title, full_text, error}>.
 */
export function spawnFetchPage(jobUrl) {
  return new Promise((resolve, reject) => {
    const args = [
      '-m', 'automation.workflows.run',
      '--company', '_jd_fetch',
      '--job-url', jobUrl,
      '--mode',    'fetch-page',
    ];
    const child = spawn(config.python, args, {
      cwd:   config.projectRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => {
      try {
        const last = stdout.trim().split('\n').pop() || '';
        resolve(JSON.parse(last));
      } catch {
        reject(new Error(`fetch-page failed (exit ${code}): ${stderr.slice(0, 300)}`));
      }
    });
    child.on('error', reject);
  });
}

const OLLAMA_URL   = process.env.OLLAMA_URL   || 'http://localhost:11434/api/generate';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'gemma2:2b';

const JD_EXTRACT_PROMPT = (text) => (
  'You are a job-posting analyst. From the page text below, extract and '
  + 'organise ALL of the following sections that exist in the posting. '
  + 'Use these exact section headers and omit any section that has no content.\n\n'
  + '## Role Overview\n'
  + 'A 2-4 sentence summary of what the role is and what team/product it supports.\n\n'
  + '## Responsibilities\n'
  + 'Bullet-point list of what the person will do day-to-day.\n\n'
  + '## Required Skills & Experience\n'
  + 'Bullet-point list of must-have skills, technologies, years of experience, '
  + 'and any hard requirements (e.g. security clearance, specific certifications).\n\n'
  + '## Preferred / Nice-to-Have\n'
  + 'Bullet-point list of preferred but not mandatory skills or experience.\n\n'
  + '## Education\n'
  + 'Required or preferred degree / field of study.\n\n'
  + '## Location & Work Mode\n'
  + 'Office location, remote/hybrid/onsite policy, relocation requirement.\n\n'
  + '## Work Authorization\n'
  + 'Whether sponsorship is offered, citizenship/visa restrictions if any.\n\n'
  + '## Compensation\n'
  + "Salary range or 'Not specified' if absent.\n\n"
  + 'Rules:\n'
  + '- Do NOT include navigation links, cookie banners, footer text, '
  + 'company awards, or equal-opportunity boilerplate.\n'
  + '- Keep bullet points concise (one line each).\n'
  + '- Do not add any preamble before the first section header.\n\n'
  + `PAGE TEXT:\n${text.slice(0, 8000)}`
);

/**
 * Call local Ollama directly from Node to extract JD sections from plain text.
 * Returns a Promise<string> — the extracted JD text.
 */
/**
 * Use local Ollama to score every profile against a JD.
 * profiles: array of { email, name, current_title, years_experience, work_auth, skills }
 * Returns: array of { email, match, score, reason, missing }
 *   match: 'strong' | 'partial' | 'weak' | 'no'
 *   score: 0-100
 *   reason: one sentence
 *   missing: string[] of missing requirements
 */
export async function ollamaMatchCustomers(jdText, profiles) {
  if (!profiles.length) return [];

  const candidateLines = profiles.map((p, i) => {
    const parts = [
      `${i + 1}. email:${p.email}`,
      `name:${p.name || 'Unknown'}`,
      `title:${p.current_title || p.headline || '—'}`,
      `years:${p.years_experience ?? '?'}`,
      `auth:${p.work_auth || '?'}`,
      `skills:${(p.skills || '').slice(0, 200)}`,
    ];
    return parts.join(' | ');
  }).join('\n');

  const prompt =
    'You are a technical recruiter. Evaluate each candidate against the job description below.\n'
    + 'Return ONLY a valid JSON array — one object per candidate — with these fields:\n'
    + '  email (string), match ("strong"|"partial"|"weak"|"no"), score (0-100 integer),\n'
    + '  reason (one sentence ≤15 words), missing (array of missing requirement strings)\n\n'
    + 'Scoring guide:\n'
    + '  strong  = 75-100  : meets almost all required skills and experience\n'
    + '  partial = 45-74   : meets core skills but gaps in experience or some requirements\n'
    + '  weak    = 20-44   : significant skill or experience gaps\n'
    + '  no      = 0-19    : fundamentally unqualified or ineligible (e.g. clearance required, wrong auth)\n\n'
    + `JOB DESCRIPTION:\n${jdText.slice(0, 4000)}\n\n`
    + `CANDIDATES:\n${candidateLines}\n\n`
    + 'Return ONLY the JSON array, no extra text.';

  const body = JSON.stringify({
    model:   OLLAMA_MODEL,
    prompt,
    stream:  false,
    format:  'json',
    options: { temperature: 0.1, num_predict: 2000 },
  });

  const resp = await fetch(OLLAMA_URL, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal:  AbortSignal.timeout(180_000),
  });

  if (!resp.ok) throw new Error(`Ollama responded ${resp.status}`);
  const data = await resp.json();
  const raw  = (data.response || '').trim();

  // Parse — tolerate Ollama wrapping in an object key
  let parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    const key = Object.keys(parsed).find((k) => Array.isArray(parsed[k]));
    parsed = key ? parsed[key] : [];
  }
  return parsed;
}

export async function ollamaExtractJd(fullText) {
  const body = JSON.stringify({
    model:   OLLAMA_MODEL,
    prompt:  JD_EXTRACT_PROMPT(fullText),
    stream:  false,
    options: { temperature: 0.1, num_predict: 1500 },
  });

  const resp = await fetch(OLLAMA_URL, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal:  AbortSignal.timeout(120_000),
  });

  if (!resp.ok) throw new Error(`Ollama responded ${resp.status}`);
  const data = await resp.json();
  return (data.response || '').trim();
}

/**
 * Spawn Python to open jobUrl headlessly and extract the JD text.
 * Returns a Promise<{status, url, title, full_text, jd_text, error}>.
 */
export function spawnFetchJd(jobUrl) {
  return new Promise((resolve, reject) => {
    const args = [
      '-m', 'automation.workflows.run',
      '--company', '_jd_fetch',
      '--job-url', jobUrl,
      '--mode',    'fetch-jd',
    ];
    const child = spawn(config.python, args, {
      cwd:   config.projectRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => {
      try {
        const last = stdout.trim().split('\n').pop() || '';
        resolve(JSON.parse(last));
      } catch {
        reject(new Error(`fetch-jd failed (exit ${code}): ${stderr.slice(0, 300)}`));
      }
    });
    child.on('error', reject);
  });
}

export function launchGraph({ companyName, threadId, jobUrl, jobTitle, mode, playbook, profile }) {
  workflowModel.updateThreadStatus(threadId, mode === 'resume' ? 'running' : 'recording');

  const resumePath = (profile?.resume_folder && profile?.default_resume)
    ? path.join(profile.resume_folder, profile.default_resume)
    : (profile?.resume_path || '');

  const args = [
    '-m', 'automation.workflows.run',
    '--company',   companyName,
    '--job-url',   jobUrl,
    '--job-title', jobTitle || '',
    '--thread-id', threadId,
    '--mode',      mode || 'explore',
    '--playbook',  playbook || '',
    '--profile',   JSON.stringify({ ...(profile || {}), resume_path: resumePath }),
    '--root',      path.join(config.projectRoot, 'data'),
  ];

  const child = spawn(config.python, args, {
    cwd: config.projectRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });

  child.on('close', (code) => {
    try {
      const last = stdout.trim().split('\n').pop() || '';
      const result = JSON.parse(last);
      const existing = workflowModel.getThread(threadId);
      workflowModel.upsertThread({
        threadId,
        companyName,
        jobUrl,
        jobTitle:       jobTitle || '',
        mode:           mode || 'explore',
        status:         result.status || (code === 0 ? 'applied' : 'failed'),
        errorText:      result.error  || (code !== 0 ? `Exit ${code}` : ''),
        screenshotPath: result.screenshot_path || '',
        playbookText:   result.playbook        || '',
        familyLabel:    result.family_label    || '',
        profileId:      existing?.profile_id   ?? null,
        jobId:          existing?.job_id       ?? null,
        playbookPath:   existing?.playbook_path ?? '',
        currentStep:    '',
      });
    } catch {
      workflowModel.updateThreadStatus(threadId, 'failed');
    }
  });
}

export function screenshotPath(companyName, threadId, profileId) {
  const thread = workflowModel.getThread(threadId);
  if (!thread || thread.company_name !== companyName || thread.profile_id !== profileId) {
    return null;
  }
  return thread.screenshot_path || null;
}

