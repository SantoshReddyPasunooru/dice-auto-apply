import { getDb } from '../db/database.js';

export function upsertAssessment(job_url, email, row) {
  getDb().prepare(`
    INSERT INTO job_link_assessments (job_url, profile_email, relevance_score, job_category, resume_category, rejection_reason, rejected, background_mismatch, mismatch_reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_url, profile_email) DO UPDATE SET
      relevance_score = excluded.relevance_score,
      job_category = excluded.job_category,
      resume_category = excluded.resume_category,
      rejection_reason = excluded.rejection_reason,
      rejected = excluded.rejected,
      background_mismatch = excluded.background_mismatch,
      mismatch_reason = excluded.mismatch_reason
  `).run(
    job_url,
    String(email || '').trim().toLowerCase(),
    row.relevance_score ?? 50,
    row.job_category || null,
    row.resume_category || null,
    row.rejection_reason || null,
    row.rejected ? 1 : 0,
    row.background_mismatch ? 1 : 0,
    row.mismatch_reason || null,
  );
}

export function getAssessment(job_url, email) {
  return getDb().prepare(`
    SELECT * FROM job_link_assessments WHERE job_url = ? AND profile_email = ?
  `).get(job_url, String(email || '').trim().toLowerCase()) || null;
}

export function setRejected(job_url, email, rejected) {
  getDb().prepare(`
    UPDATE job_link_assessments SET rejected = ? WHERE job_url = ? AND profile_email = ?
  `).run(rejected ? 1 : 0, job_url, String(email || '').trim().toLowerCase());
}

// Returns Map<email, row> for all assessments for a job (for batch snapshot use).
export function listAssessments(job_url) {
  const rows = getDb().prepare(`
    SELECT * FROM job_link_assessments WHERE job_url = ?
  `).all(job_url);
  return new Map(rows.map((row) => [row.profile_email, row]));
}
