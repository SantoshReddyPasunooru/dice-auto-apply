import { getDb } from '../db/database.js';

function publicRow(row) {
  if (!row) return null;
  return {
    url: row.url,
    title: row.title || '',
    company: row.company || '',
    posted_date: row.posted_date || '',
    saved_at: row.created_at,
  };
}

export function listJobLinks() {
  return getDb().prepare(`
    SELECT url, title, company, posted_date, created_at
    FROM job_links
    ORDER BY datetime(created_at) DESC, id DESC
  `).all().map(publicRow);
}

export function getJobLink(url) {
  return publicRow(getDb().prepare(`
    SELECT url, title, company, posted_date, created_at
    FROM job_links
    WHERE url = ?
  `).get(url));
}

export function insertJobLink({ url, title = '', company = '', postedDate = '' }) {
  const result = getDb().prepare(`
    INSERT INTO job_links (url, title, company, posted_date)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(url) DO NOTHING
  `).run(url, title || '', company || '', postedDate || '');
  return { inserted: result.changes > 0, row: getJobLink(url) };
}

export function insertJobLinks(jobs) {
  const db = getDb();
  const insert = db.prepare(`
    INSERT INTO job_links (url, title, company, posted_date)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(url) DO NOTHING
  `);
  let inserted = 0;
  db.exec('BEGIN');
  try {
    for (const { url, title = '', company = '', postedDate = '' } of jobs) {
      inserted += insert.run(url, title || '', company || '', postedDate || '').changes;
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { inserted, total: jobs.length };
}

export function deleteAllJobLinks() {
  const result = getDb().prepare('DELETE FROM job_links').run();
  return result.changes;
}
