import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as companyService from '../services/companyService.js';
import * as workflowService from '../services/workflowService.js';
import * as workflowModel from '../models/workflowModel.js';
import * as profileModel from '../models/profileModel.js';
import { atsFromUrl, TEACHER_STUDENT_ATS } from '../lib/atsDetect.js';
import * as resumeOptimize from '../services/resumeOptimizeService.js';
import * as jobAnswerFill from '../services/jobAnswerFill.js';

export async function fetchJd(req, res) {
  const { job_url } = req.body;
  if (!job_url) return res.status(400).json({ error: 'job_url required' });
  try {
    const result = await workflowService.spawnFetchJd(job_url);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

/** Step 1 of the two-step flow: scrape the page, return plain text. */
export async function fetchPage(req, res) {
  const { job_url } = req.body;
  if (!job_url) return res.status(400).json({ error: 'job_url required' });
  try {
    const result = await workflowService.spawnFetchPage(job_url);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

/**
 * Save JD text for the given URL then optimize all eligible customer resumes.
 * POST /api/companies/workflow/optimize-resumes
 * Body: { job_url, jd_text, job_title? }
 */
export async function optimizeResumes(req, res) {
  const { job_url, jd_text, job_title } = req.body;
  if (!job_url)  return res.status(400).json({ error: 'job_url required' });
  if (!jd_text)  return res.status(400).json({ error: 'jd_text required' });
  try {
    // 1. Persist the JD so optimizeResume() can read it
    resumeOptimize.savePastedDescription(req.user, {
      url:         job_url,
      description: jd_text,
      title:       job_title || '',
    });
    // 2. Run per-customer resume rewrite + ATS scoring
    const result = await jobAnswerFill.optimizeAllProfiles(req.user, { url: job_url });
    res.json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
}

/** Match all profiles against a JD text using Ollama. */
export async function matchCustomers(req, res) {
  const { jd_text } = req.body;
  if (!jd_text) return res.status(400).json({ error: 'jd_text required' });
  try {
    const profiles = profileModel.listProfilesDetailed();
    const matches  = await workflowService.ollamaMatchCustomers(jd_text, profiles);
    res.json({ matches });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

/** Step 2 of the two-step flow: run Ollama on pre-fetched plain text. */
export async function extractJd(req, res) {
  const { full_text, url, title } = req.body;
  if (!full_text) return res.status(400).json({ error: 'full_text required' });
  try {
    const jd_text = await workflowService.ollamaExtractJd(full_text);
    res.json({ status: 'ok', url: url || '', title: title || '', jd_text, error: '' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export function list(req, res) {
  res.json(companyService.applicableNames());
}

export function groups(req, res) {
  res.json(companyService.companyGroups());
}

export function watched(req, res) {
  res.json(workflowService.watchedCompanies(req.profileId));
}

export function workflow(req, res) {
  res.json(workflowService.companyDetail(req.params.company, req.profileId));
}

export function savePlaybook(req, res) {
  res.json(workflowService.savePlaybook(
    req.params.company,
    req.body.thread_id,
    req.body.playbook || '',
    req.profileId,
  ));
}

export function stopWorkflow(req, res) {
  const { thread_id } = req.body;
  if (!thread_id) return res.status(400).json({ error: 'thread_id required' });
  try {
    workflowService.createStopSignal(thread_id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export function uploadResume(req, res) {
  const { thread_id } = req.body;
  if (!thread_id) return res.status(400).json({ error: 'thread_id required' });
  const thread = workflowModel.getThread(thread_id);
  if (!thread) return res.status(404).json({ error: 'Thread not found' });
  const profile = thread.profile_id
    ? profileModel.getProfileById(thread.profile_id)
    : profileModel.getProfileById(req.profileId);
  if (!profile) return res.status(400).json({ error: 'No profile linked to this thread' });
  const resumePath = (profile.resume_folder && profile.default_resume)
    ? path.join(profile.resume_folder, profile.default_resume)
    : (profile.resume_path || '');
  if (!resumePath) return res.status(400).json({ error: 'Profile has no resume file' });
  try {
    workflowService.uploadResumeToSession(thread_id, resumePath);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: `Upload failed: ${err.message}` });
  }
}

export function getThread(req, res) {
  const thread = workflowModel.getThread(req.params.threadId);
  if (!thread) return res.status(404).json({ error: 'Thread not found' });
  res.json(thread);
}

export function startWorkflow(req, res) {
  const { job_url, job_title, profile_email } = req.body;
  if (!job_url) return res.status(400).json({ error: 'job_url required' });
  const ats = atsFromUrl(job_url);
  if (!TEACHER_STUDENT_ATS.has(ats)) {
    return res.status(400).json({
      error: `Teacher-student workflow only supports Workday jobs. Detected ATS: ${ats}. Use the normal apply flow for this URL.`,
      ats,
    });
  }
  const profile = profile_email
    ? profileModel.getProfileRow(profile_email)
    : profileModel.getProfileById(req.profileId);
  const threadId = randomUUID();
  workflowService.saveThread({
    threadId,
    companyName:   req.params.company,
    jobUrl:        job_url,
    jobTitle:      job_title || '',
    mode:          'explore',
    status:        'recording',
    profileId:     profile?.id ?? null,
    jobId:         null,
    playbookPath:  '',
    playbookText:  '',
    familyLabel:   '',
    errorText:     '',
    screenshotPath: '',
    currentStep:   '',
  });
  workflowService.launchGraph({
    companyName: req.params.company,
    threadId,
    jobUrl:      job_url,
    jobTitle:    job_title || '',
    mode:        'explore',
    playbook:    '',
    profile,
  });
  res.json({ thread_id: threadId });
}

export function resumeWorkflow(req, res) {
  const { thread_id, playbook } = req.body;
  const thread = workflowModel.getThread(thread_id);
  if (!thread || thread.company_name !== req.params.company) {
    return res.status(404).json({ error: 'Thread not found' });
  }
  const profile = thread.profile_id
    ? profileModel.getProfileById(thread.profile_id)
    : profileModel.getProfileById(req.profileId);
  workflowService.launchGraph({
    companyName: req.params.company,
    threadId:    thread_id,
    jobUrl:      thread.job_url,
    jobTitle:    thread.job_title || '',
    mode:        'resume',
    playbook:    playbook || thread.playbook_text || '',
    profile,
  });
  res.json({ ok: true });
}

export function screenshot(req, res) {
  const filePath = workflowService.screenshotPath(req.params.company, req.query.thread, req.profileId);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Screenshot not found' });
    return;
  }
  res.sendFile(filePath);
}
