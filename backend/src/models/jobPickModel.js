import { getDb } from '../db/database.js';

export function listPickedEmails(jobUrl) {
  return getDb().prepare(`
    SELECT profile_email
    FROM job_link_picks
    WHERE job_url = ?
    ORDER BY datetime(created_at) ASC, id ASC
  `).all(jobUrl).map((row) => row.profile_email);
}

export function replacePicks(jobUrl, emails) {
  const db = getDb();
  db.prepare('DELETE FROM job_link_picks WHERE job_url = ?').run(jobUrl);
  const insert = db.prepare(`
    INSERT INTO job_link_picks (job_url, profile_email)
    VALUES (?, ?)
  `);
  for (const email of emails) insert.run(jobUrl, email);
  return listPickedEmails(jobUrl);
}
