import { getDb } from '../db/database.js';

export function getJobDescription(jobUrl) {
  const row = getDb().prepare(`
    SELECT job_url, title, description, updated_at
    FROM job_descriptions
    WHERE job_url = ?
  `).get(jobUrl);
  if (!row) return null;
  return {
    job_url: row.job_url,
    title: row.title || '',
    description: row.description || '',
    updated_at: row.updated_at,
  };
}

export function saveJobDescription(jobUrl, { title = '', description = '' } = {}) {
  const text = String(description || '').trim();
  const heading = String(title || '').trim();
  if (!text && !heading) return getJobDescription(jobUrl);
  getDb().prepare(`
    INSERT INTO job_descriptions (job_url, title, description, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(job_url) DO UPDATE SET
      title = COALESCE(NULLIF(excluded.title, ''), job_descriptions.title),
      description = CASE
        WHEN excluded.description != '' THEN excluded.description
        ELSE job_descriptions.description
      END,
      updated_at = datetime('now')
  `).run(jobUrl, heading, text);
  return getJobDescription(jobUrl);
}
