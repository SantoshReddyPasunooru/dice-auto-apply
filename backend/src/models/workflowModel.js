import { getDb } from '../db/database.js';

export function upsertFamily({ companyName, label, fingerprint, playbookPath, stepsPath }) {
  getDb().prepare(`
    INSERT INTO company_form_families (company_name, label, fingerprint, playbook_path, steps_path, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(company_name, fingerprint) DO UPDATE SET
      label = excluded.label,
      playbook_path = excluded.playbook_path,
      steps_path = excluded.steps_path,
      updated_at = datetime('now')
  `).run(companyName, label, fingerprint, playbookPath || '', stepsPath || '');
  return getFamily(companyName, fingerprint);
}

export function getFamily(companyName, fingerprint) {
  return getDb().prepare(`
    SELECT company_name, label, fingerprint, playbook_path, steps_path, created_at, updated_at
    FROM company_form_families
    WHERE company_name = ? AND fingerprint = ?
  `).get(companyName, fingerprint) || null;
}

export function listFamilies(companyName) {
  return getDb().prepare(`
    SELECT company_name, label, fingerprint, playbook_path, steps_path, created_at, updated_at
    FROM company_form_families
    WHERE company_name = ?
    ORDER BY label COLLATE NOCASE
  `).all(companyName);
}

export function upsertThread(thread) {
  getDb().prepare(`
    INSERT INTO company_apply_threads (
      thread_id, company_name, job_id, profile_id, mode, status,
      error_text, screenshot_path, playbook_path, playbook_text, family_label,
      job_title, job_url, current_step, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(thread_id) DO UPDATE SET
      company_name = excluded.company_name,
      job_id = excluded.job_id,
      profile_id = excluded.profile_id,
      mode = excluded.mode,
      status = excluded.status,
      error_text = excluded.error_text,
      screenshot_path = excluded.screenshot_path,
      playbook_path = excluded.playbook_path,
      playbook_text = excluded.playbook_text,
      family_label = excluded.family_label,
      job_title = excluded.job_title,
      job_url = excluded.job_url,
      current_step = excluded.current_step,
      updated_at = datetime('now')
  `).run(
    thread.threadId,
    thread.companyName,
    thread.jobId ?? null,
    thread.profileId ?? null,
    thread.mode,
    thread.status,
    thread.errorText || '',
    thread.screenshotPath || '',
    thread.playbookPath || '',
    thread.playbookText || '',
    thread.familyLabel || '',
    thread.jobTitle || '',
    thread.jobUrl || '',
    thread.currentStep || '',
  );
  return getThread(thread.threadId);
}

export function getThread(threadId) {
  return decorateThread(getDb().prepare(`
    SELECT thread_id, company_name, job_id, profile_id, mode, status,
           error_text, screenshot_path, playbook_path, playbook_text, family_label,
           job_title, job_url, current_step, questions_json, updated_at
    FROM company_apply_threads
    WHERE thread_id = ?
  `).get(threadId)) || null;
}

const THREAD_COLUMNS = `
    thread_id, company_name, job_id, profile_id, mode, status,
    error_text, screenshot_path, playbook_path, playbook_text, family_label,
    job_title, job_url, current_step, questions_json, updated_at
`;

export function pausedThread(companyName, profileId) {
  return decorateThread(getDb().prepare(`
    SELECT ${THREAD_COLUMNS}
    FROM company_apply_threads
    WHERE company_name = ? AND profile_id = ? AND status = 'paused'
    ORDER BY updated_at DESC, id DESC
    LIMIT 1
  `).get(companyName, profileId));
}

export function listThreads(companyName, profileId, limit = 8) {
  if (profileId == null) {
    return getDb().prepare(`
      SELECT ${THREAD_COLUMNS}
      FROM company_apply_threads
      WHERE company_name = ?
      ORDER BY updated_at DESC, id DESC
      LIMIT ?
    `).all(companyName, limit).map(decorateThread);
  }
  return getDb().prepare(`
    SELECT ${THREAD_COLUMNS}
    FROM company_apply_threads
    WHERE company_name = ? AND profile_id = ?
    ORDER BY updated_at DESC, id DESC
    LIMIT ?
  `).all(companyName, profileId, limit).map(decorateThread);
}

export function latestThread(companyName, profileId) {
  return listThreads(companyName, profileId, 1)[0] || null;
}

export function listRecentThreads(profileId, limit = 1) {
  if (profileId == null) {
    return getDb().prepare(`
      SELECT ${THREAD_COLUMNS}
      FROM company_apply_threads
      ORDER BY updated_at DESC, id DESC
      LIMIT ?
    `).all(limit).map(decorateThread);
  }
  return getDb().prepare(`
    SELECT ${THREAD_COLUMNS}
    FROM company_apply_threads
    WHERE profile_id = ?
    ORDER BY updated_at DESC, id DESC
    LIMIT ?
  `).all(profileId, limit).map(decorateThread);
}

export function updateThreadPlaybook(threadId, playbookText) {
  getDb().prepare(`
    UPDATE company_apply_threads
    SET playbook_text = ?, updated_at = datetime('now')
    WHERE thread_id = ?
  `).run(playbookText, threadId);
  return getThread(threadId);
}

export function watchedCompanies(profileId) {
  const families = getDb().prepare(`
    SELECT DISTINCT company_name FROM company_form_families
  `).all().map((row) => row.company_name);
  const threads = getDb().prepare(`
    SELECT DISTINCT company_name FROM company_apply_threads
    WHERE profile_id = ?
  `).all(profileId).map((row) => row.company_name);
  return [...new Set([...families, ...threads])].sort((a, b) => a.localeCompare(b));
}

export function updateThreadStatus(threadId, status) {
  getDb().prepare(`
    UPDATE company_apply_threads
    SET status = ?, updated_at = datetime('now')
    WHERE thread_id = ?
  `).run(status, threadId);
  return getThread(threadId);
}

export function updateThreadQuestions(threadId, questions, currentStep = 'applicant') {
  getDb().prepare(`
    UPDATE company_apply_threads
    SET questions_json = ?, current_step = ?, updated_at = datetime('now')
    WHERE thread_id = ?
  `).run(JSON.stringify(questions || []), currentStep, threadId);
  return getThread(threadId);
}

export function updateThreadStep(threadId, currentStep) {
  getDb().prepare(`
    UPDATE company_apply_threads
    SET current_step = ?, updated_at = datetime('now')
    WHERE thread_id = ?
  `).run(currentStep, threadId);
  return getThread(threadId);
}

function decorateThread(row) {
  if (!row) return null;
  let questions = [];
  try {
    questions = JSON.parse(row.questions_json || '[]');
  } catch {
    questions = [];
  }
  return { ...row, questions };
}
