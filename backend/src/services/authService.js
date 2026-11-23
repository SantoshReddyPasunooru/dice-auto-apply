import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { getDb } from '../db/database.js';

const SESSION_DAYS = 30;
export const ADMIN_EMAIL = 'admin1@gmail.com';
export const ADMIN_PASSWORD = 'Yagnesh+12345';

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(String(password || ''), salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, expectedHash) {
  try {
    const actual = scryptSync(String(password || ''), salt, 64);
    const expected = Buffer.from(String(expectedHash || ''), 'hex');
    return expected.length === actual.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function createSessionToken() {
  return randomBytes(32).toString('hex');
}

export function findUserByEmail(email) {
  return getDb().prepare('SELECT * FROM users WHERE email = ?').get(normalizeEmail(email)) || null;
}

export function isAdminEmail(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  return Boolean(getDb().prepare("SELECT id FROM users WHERE email = ? AND role = 'admin'").get(normalized));
}

export function listAdminEmails() {
  return getDb().prepare("SELECT email FROM users WHERE role = 'admin'").all()
    .map((row) => normalizeEmail(row.email));
}

export function findUserBySessionToken(token) {
  return getDb().prepare(`
    SELECT u.*, s.session_token, s.expires_at, s.revoked_at
    FROM auth_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.session_token = ?
      AND s.revoked_at IS NULL
      AND datetime(s.expires_at) > datetime('now')
  `).get(String(token || '').trim()) || null;
}

export function ensureAdminAccount({
  email = ADMIN_EMAIL,
  password = ADMIN_PASSWORD,
  name = 'Admin',
} = {}) {
  const normalized = normalizeEmail(email);
  const db = getDb();
  const existingProfile = db.prepare('SELECT id, uid FROM profiles WHERE email = ?').get(normalized);
  if (!existingProfile) {
    const uid = randomUUID();
    const data = { name, email: normalized, profile_uid: uid };
    db.prepare(`
      INSERT INTO profiles (uid, email, name, phone, location, work_auth, years_experience, skills, data_json)
      VALUES (?, ?, ?, '', '', '', 0, '', ?)
    `).run(uid, normalized, name, JSON.stringify(data));
    db.prepare(`
      INSERT INTO resumes (email, resume_folder, default_resume)
      VALUES (?, '', '')
    `).run(normalized);
  }
  const profile = db.prepare('SELECT id FROM profiles WHERE email = ?').get(normalized);
  const { salt, hash } = hashPassword(password);
  const existingUser = findUserByEmail(normalized);
  if (existingUser) {
    db.prepare(`
      UPDATE users
      SET password_hash = ?, password_salt = ?, role = 'admin', profile_id = ?, status = 'active', updated_at = datetime('now')
      WHERE email = ?
    `).run(hash, salt, profile.id, normalized);
  } else {
    db.prepare(`
      INSERT INTO users (profile_id, email, password_hash, password_salt, role, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', 'active', datetime('now'), datetime('now'))
    `).run(profile.id, normalized, hash, salt);
  }
  return findUserByEmail(normalized);
}

export function registerUser({ email, password, profileId = null }) {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    const error = new Error('email is required');
    error.status = 400;
    throw error;
  }
  if (!password || !String(password).trim()) {
    const error = new Error('password is required');
    error.status = 400;
    throw error;
  }
  const existing = findUserByEmail(normalized);
  if (existing) {
    const error = new Error('account already exists');
    error.status = 409;
    throw error;
  }

  const { salt, hash } = hashPassword(password);
  const db = getDb();
  db.prepare(`
    INSERT INTO users (profile_id, email, password_hash, password_salt, role, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'owner', 'active', datetime('now'), datetime('now'))
  `).run(profileId, normalized, hash, salt);
  return findUserByEmail(normalized);
}

export function authenticateUser({ email, password }) {
  const normalized = normalizeEmail(email);
  const user = findUserByEmail(normalized);
  if (!user) {
    const error = new Error('invalid email or password');
    error.status = 401;
    throw error;
  }
  if (!verifyPassword(password, user.password_salt, user.password_hash)) {
    const error = new Error('invalid email or password');
    error.status = 401;
    throw error;
  }

  const token = createSessionToken();
  getDb().prepare(`
    INSERT INTO auth_sessions (user_id, session_token, expires_at, last_seen_at)
    VALUES (?, ?, datetime('now', '+30 days'), datetime('now'))
  `).run(user.id, token);
  getDb().prepare(`
    UPDATE users SET last_login_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
  `).run(user.id);

  return { user: findUserByEmail(normalized), token };
}

export function logoutByToken(token) {
  const normalized = String(token || '').trim();
  if (!normalized) return { ok: true };
  getDb().prepare(`
    UPDATE auth_sessions
    SET revoked_at = datetime('now')
    WHERE session_token = ?
      AND revoked_at IS NULL
  `).run(normalized);
  return { ok: true };
}

export function touchSession(token) {
  const normalized = String(token || '').trim();
  if (!normalized) return null;
  const user = findUserBySessionToken(normalized);
  if (!user) return null;
  getDb().prepare(`
    UPDATE auth_sessions
    SET last_seen_at = datetime('now')
    WHERE session_token = ?
  `).run(normalized);
  return user;
}

export function sessionDays() {
  return SESSION_DAYS;
}
