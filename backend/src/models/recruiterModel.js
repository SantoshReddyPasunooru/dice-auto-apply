import { getDb } from '../db/database.js';
import * as profileModel from './profileModel.js';

export function replaceRecruiters(profileEmail, rows) {
  const db = getDb();
  const profileId = profileModel.getProfileId(profileEmail);
  const insert = db.prepare(`
    INSERT INTO recruiters (profile_id, email, name, company, title, location, source, last_status, last_seen, times_contacted)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM recruiters WHERE profile_id = ?').run(profileId);
    for (const row of rows) {
      if (!row.email) continue;
      insert.run(
        profileId,
        row.email,
        row.name || '',
        row.company || '',
        row.title || '',
        row.location || '',
        row.source || '',
        row.last_status || '',
        row.last_seen || '',
        row.times_contacted || '1',
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function listRecruiters(profileEmail) {
  const profileId = profileModel.getProfileId(profileEmail);
  return getDb().prepare(`
    SELECT email, name, company, title, location, source, last_status, last_seen, times_contacted
    FROM recruiters
    WHERE profile_id = ?
    ORDER BY last_seen DESC
  `).all(profileId);
}
