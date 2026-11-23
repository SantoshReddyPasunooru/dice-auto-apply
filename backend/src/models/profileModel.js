import { randomUUID } from 'node:crypto';
import { getDb } from '../db/database.js';

export function upsertProfile(email, data, resume = {}) {
  const db = getDb();
  db.prepare(`
    INSERT INTO profiles (uid, email, name, phone, location, work_auth, years_experience, skills, chrome_profile, data_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET
      uid = COALESCE(profiles.uid, excluded.uid),
      name = excluded.name,
      phone = excluded.phone,
      location = excluded.location,
      work_auth = excluded.work_auth,
      years_experience = excluded.years_experience,
      skills = excluded.skills,
      chrome_profile = COALESCE(excluded.chrome_profile, profiles.chrome_profile),
      data_json = CASE WHEN excluded.chrome_profile IS NOT NULL THEN excluded.data_json
                       ELSE json_patch(excluded.data_json, json_object('chrome_profile', profiles.chrome_profile)) END
  `).run(
    data.profile_uid || randomUUID(),
    email,
    data.name || '',
    data.phone || '',
    data.location || '',
    data.work_auth || '',
    Number(data.years_experience || 0),
    data.skills || '',
    data.chrome_profile || null,
    JSON.stringify(data),
  );
  db.prepare(`
    INSERT INTO resumes (email, resume_folder, default_resume)
    VALUES (?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET
      resume_folder = excluded.resume_folder,
      default_resume = excluded.default_resume
  `).run(email, resume.resume_folder || '', resume.default_resume || '');
  return getProfileRow(email);
}

export function getProfileRow(email) {
  const profile = getDb().prepare(`
    SELECT id, uid, email, chrome_profile, data_json
    FROM profiles
    WHERE email = ?
  `).get(email);
  const resume = getDb().prepare(`
    SELECT resume_folder, default_resume
    FROM resumes
    WHERE email = ?
  `).get(email);
  if (!profile && !resume) return null;
  return {
    ...(profile ? JSON.parse(profile.data_json) : {}),
    ...(resume || {}),
    id: profile?.id ?? null,
    profile_uid: profile?.uid ?? null,
    email,
    // Always read chrome_profile from its dedicated column so it isn't
    // wiped by a data_json overwrite from a save that omits the field.
    chrome_profile: profile?.chrome_profile ?? null,
  };
}

export function getProfileId(email) {
  return getProfileRow(email)?.id ?? null;
}

export function getProfileUid(email) {
  return getDb().prepare('SELECT uid FROM profiles WHERE email = ?').get(email)?.uid ?? null;
}

export function listProfiles() {
  return getDb().prepare(`
    SELECT id, uid, email, name FROM profiles ORDER BY name COLLATE NOCASE, email
  `).all();
}

export function getProfileById(id) {
  const row = getDb().prepare('SELECT email FROM profiles WHERE id = ?').get(Number(id));
  return row ? getProfileRow(row.email) : null;
}

export function listProfilesDetailed() {
  return listProfiles().map((row) => getProfileRow(row.email)).filter(Boolean);
}

export function getProfile(email) {
  return getProfileRow(email);
}

export function deleteProfile(email) {
  const row = getProfileRow(email);
  if (!row?.id) return false;
  const db = getDb();
  const id = row.id;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM company_apply_threads WHERE profile_id = ?').run(id);
    db.prepare('DELETE FROM runs WHERE profile_id = ? OR profile_email = ?').run(id, email);
    const users = db.prepare('SELECT id, role FROM users WHERE profile_id = ? OR email = ?').all(id, email);
    for (const user of users) {
      if (user.role === 'admin') {
        db.prepare('UPDATE users SET profile_id = NULL WHERE id = ?').run(user.id);
      } else {
        db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(user.id);
        db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
      }
    }
    db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return true;
}

export function renameProfileEmail(from, to) {
  const raw = getDb().prepare('SELECT id, data_json FROM profiles WHERE email = ?').get(from);
  if (!raw?.id) return false;
  const data = JSON.parse(raw.data_json || '{}');
  data.email = to;
  const db = getDb();
  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE profiles
      SET email = ?, data_json = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(to, JSON.stringify(data), raw.id);
    db.prepare('UPDATE resumes SET email = ? WHERE email = ?').run(to, from);
    db.prepare("UPDATE users SET email = ? WHERE email = ? AND role != 'admin'").run(to, from);
    db.prepare('UPDATE jobs SET profile_email = ? WHERE profile_email = ?').run(to, from);
    db.prepare('UPDATE runs SET profile_email = ? WHERE profile_email = ?').run(to, from);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return true;
}
