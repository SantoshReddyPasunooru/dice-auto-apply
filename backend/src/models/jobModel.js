import { getDb } from '../db/database.js';
import * as profileModel from './profileModel.js';

export function replaceJobs(source, profileEmail, rows) {
  const db = getDb();
  const profileId = profileModel.getProfileId(profileEmail);
  const remove = db.prepare('DELETE FROM jobs WHERE source = ? AND profile_id = ?');
  const insert = db.prepare(`
    INSERT INTO jobs (source, profile_id, profile_email, timestamp, job_title, company, location, job_url, status, ats)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.exec('BEGIN');
  try {
    remove.run(source, profileId);
    for (const row of rows) {
      insert.run(
        source,
        profileId,
        profileEmail,
        row.timestamp || '',
        row.job_title || '',
        row.company || '',
        row.location || '',
        row.job_url || '',
        row.status || '',
        row.ats || '',
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function listJobs(source, profileEmail, limit) {
  const profileId = profileModel.getProfileId(profileEmail);
  return getDb().prepare(`
    SELECT id, timestamp, job_title, company, location, job_url, status, ats, profile_email
    FROM jobs
    WHERE source = ? AND profile_id = ?
    ORDER BY timestamp DESC, id DESC
    LIMIT ?
  `).all(source, profileId, limit);
}

export function listJobsBySource(source, limit) {
  return getDb().prepare(`
    SELECT id, timestamp, job_title, company, location, job_url, status, ats, profile_email
    FROM jobs
    WHERE source = ?
    ORDER BY timestamp DESC, id DESC
    LIMIT ?
  `).all(source, limit);
}

export function setJobStatusByUrl(profileEmail, jobUrl, status) {
  const profileId = profileModel.getProfileId(profileEmail);
  if (!profileId || !jobUrl) return 0;
  return getDb().prepare(`
    UPDATE jobs SET status = ? WHERE profile_id = ? AND job_url = ?
  `).run(status, profileId, jobUrl).changes;
}

export function getJob(id) {
  return getDb().prepare(`
    SELECT id, source, profile_id, profile_email, timestamp, job_title, company, location, job_url, status, ats
    FROM jobs
    WHERE id = ?
  `).get(id) || null;
}

export function countJobs(source, profileEmail) {
  const profileId = profileModel.getProfileId(profileEmail);
  const rows = getDb().prepare(`
    SELECT status FROM jobs WHERE source = ? AND profile_id = ?
  `).all(source, profileId);
  return rows.reduce((stats, row) => {
    const status = row.status || '';
    if (status === 'applied') stats.applied += 1;
    else if (status.startsWith('error')) stats.errors += 1;
    return stats;
  }, { applied: 0, errors: 0 });
}
