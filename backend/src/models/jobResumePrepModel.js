import { getDb } from '../db/database.js';

export function insertPreparedJob(row = {}) {
  getDb().prepare(`
    INSERT INTO job_resume_preps (
      job_url, job_title, company, customer_email, customer_name,
      resume_path, ats_before, ats_after, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now', 'localtime')))
  `).run(
    row.job_url,
    row.job_title || '',
    row.company || '',
    row.customer_email,
    row.customer_name || '',
    row.resume_path,
    row.ats_before ?? null,
    row.ats_after ?? null,
    row.created_at || null,
  );
  return listPreparedJobs({ day: String(row.created_at || '').slice(0, 10) || undefined }).rows[0];
}

// Confirmed live (two separate Artefact postings -- a LinkedIn-wrapped one and a North
// America careers-page one -- sharing the exact same company+title): the resume folder is
// keyed only by company+title with no per-job distinction, so a second, different job
// posting silently lands in the very same folder as an earlier one, overwriting its resume
// (and, since the submission screenshot reuses that same folder, its proof screenshot too).
// Used to detect that before it happens, so the second job can get its own folder instead.
export function resumePathUsedByOtherJob(resumePath, jobUrl, email) {
  return Boolean(getDb().prepare(`
    SELECT 1 FROM job_resume_preps WHERE customer_email = ? AND resume_path = ? AND job_url != ? LIMIT 1
  `).get(String(email || '').trim().toLowerCase(), resumePath, jobUrl));
}

export function latestPreparedJob(jobUrl, email) {
  return getDb().prepare(`
    SELECT id, job_url, job_title, company, customer_email, customer_name,
           resume_path, ats_before, ats_after, created_at
    FROM job_resume_preps
    WHERE job_url = ? AND customer_email = ?
    ORDER BY datetime(created_at) DESC, id DESC
    LIMIT 1
  `).get(jobUrl, String(email || '').trim().toLowerCase()) || null;
}

export function listPreparedJobs({ day } = {}) {
  const wanted = String(day || '').trim() || localDay();
  const rows = getDb().prepare(`
    SELECT id, job_url, job_title, company, customer_email, customer_name,
           resume_path, ats_before, ats_after, created_at
    FROM job_resume_preps
    WHERE substr(created_at, 1, 10) = ?
    ORDER BY created_at DESC, id DESC
  `).all(wanted);
  return { day: wanted, count: rows.length, rows };
}

// Returns Map<customer_email, row> of the latest prep per customer for a job.
export function listLatestPreps(jobUrl) {
  const rows = getDb().prepare(`
    SELECT customer_email, resume_path, ats_before, ats_after
    FROM job_resume_preps
    WHERE job_url = ? AND id IN (
      SELECT MAX(id) FROM job_resume_preps WHERE job_url = ? GROUP BY customer_email
    )
  `).all(jobUrl, jobUrl);
  return new Map(rows.map((row) => [row.customer_email, row]));
}

function localDay(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
