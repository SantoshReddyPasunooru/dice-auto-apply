import { getDb } from '../db/database.js';

export function getJobFields(jobUrl) {
  const row = getDb().prepare(`
    SELECT questions_json
    FROM job_link_fields
    WHERE job_url = ?
  `).get(jobUrl);
  if (!row) return null;
  try {
    const questions = JSON.parse(row.questions_json || '[]');
    return Array.isArray(questions) ? questions : null;
  } catch {
    return null;
  }
}

export function saveJobFields(jobUrl, questions) {
  getDb().prepare(`
    INSERT INTO job_link_fields (job_url, questions_json, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(job_url) DO UPDATE SET
      questions_json = excluded.questions_json,
      updated_at = datetime('now')
  `).run(jobUrl, JSON.stringify(questions || []));
  return getJobFields(jobUrl);
}
