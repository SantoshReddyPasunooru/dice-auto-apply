import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config/index.js';
import { diceSessionDir } from '../lib/files.js';

let db;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

const LEGACY_FILES = [
  'external_applied_jobs.csv',
  'handshake_applied_jobs.csv',
  'linkedin_applied_jobs.csv',
  'recruiters.csv',
  'linkedin_config.json',
  'gmail_credentials.json',
  'resume_tailor_history.json',
];

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function columnNames(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name);
}

function ensureColumn(db, table, column, definition) {
  if (!columnNames(db, table).includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function migrateSchema(db) {
  if (!columnNames(db, 'profiles').includes('id')) {
    throw new Error(`Database ${config.dbPath} predates the profiles.id schema; move it aside and restart to rebuild it.`);
  }
  ensureColumn(db, 'profiles', 'uid', 'TEXT');
  ensureColumn(db, 'runs', 'profile_id', 'INTEGER');
  ensureColumn(db, 'company_apply_threads', 'job_title', 'TEXT');
  ensureColumn(db, 'company_apply_threads', 'job_url', 'TEXT');
  ensureColumn(db, 'company_apply_threads', 'current_step', 'TEXT');
  ensureColumn(db, 'company_apply_threads', 'questions_json', 'TEXT');
  ensureColumn(db, 'job_link_assessments', 'background_mismatch', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'job_link_assessments', 'mismatch_reason', 'TEXT');
  ensureColumn(db, 'apply_runs', 'batch_session', 'TEXT');
  ensureColumn(db, 'apply_runs', 'tab_index', 'INTEGER');
  ensureColumn(db, 'apply_runs', 'fill_passes', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'apply_runs', 'leftover_fields', 'TEXT');
  ensureColumn(db, 'apply_runs', 'page_url', 'TEXT');
  ensureColumn(db, 'apply_runs', 'page_attempts', 'INTEGER NOT NULL DEFAULT 0');
  // "Clear all" on the Dashboard sets this instead of deleting the row -- Reports still
  // needs every submitted run for its daily counts, and background automation (queue
  // promotion, pause/resume, screenshot capture) still needs every row regardless of
  // status, so hiding is scoped to the Dashboard's own read path (dashboardRuns) only.
  ensureColumn(db, 'apply_runs', 'dashboard_hidden', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'profiles', 'chrome_profile', 'TEXT');
  ensureColumn(db, 'job_links', 'posted_date', 'TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS profile_embeddings (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id  INTEGER NOT NULL,
    chunk_key    TEXT    NOT NULL,
    chunk_text   TEXT    NOT NULL,
    embedding    TEXT    NOT NULL,
    profile_hash TEXT    NOT NULL,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (customer_id, chunk_key)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS customer_credentials (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id    INTEGER NOT NULL,
    company_domain TEXT    NOT NULL,
    login_email    TEXT    NOT NULL,
    password       TEXT    NOT NULL,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
    last_used_at   TEXT,
    UNIQUE(customer_id, company_domain)
  )`);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_uid ON profiles(uid)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_jobs_owner ON jobs(profile_id, source)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_runs_owner ON runs(profile_id, feature)');
}

function seedProfileAndAuth(db) {
  const profilesPath = path.join(config.dataDir, 'profiles.json');
  const resumesPath = path.join(config.dataDir, 'resumes.json');
  const profiles = readJson(profilesPath, {});
  const resumes = readJson(resumesPath, {});
  let profilesChanged = false;

  for (const [email, profile] of Object.entries(profiles)) {
    const payload = profile || {};
    const existing = db.prepare('SELECT id, uid FROM profiles WHERE email = ?').get(email);
    const uid = existing?.uid || payload.profile_uid || randomUUID();
    if (payload.profile_uid !== uid) {
      payload.profile_uid = uid;
      profiles[email] = payload;
      profilesChanged = true;
    }
    db.prepare(`
      INSERT INTO profiles (uid, email, name, phone, location, work_auth, years_experience, skills, data_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        uid = COALESCE(profiles.uid, excluded.uid),
        name = excluded.name,
        phone = excluded.phone,
        location = excluded.location,
        work_auth = excluded.work_auth,
        years_experience = excluded.years_experience,
        skills = excluded.skills,
        data_json = json_patch(excluded.data_json, json_object('chrome_profile', profiles.chrome_profile))
    `).run(
      uid,
      email,
      payload.name || '',
      payload.phone || '',
      payload.location || '',
      payload.work_auth || '',
      Number(payload.years_experience || 0),
      payload.skills || '',
      JSON.stringify(payload),
    );

    const resume = resumes[email] || {};
    db.prepare(`
      INSERT INTO resumes (email, resume_folder, default_resume)
      VALUES (?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        resume_folder = excluded.resume_folder,
        default_resume = excluded.default_resume
    `).run(email, resume.resume_folder || '', resume.default_resume || '');

    const rawPassword = payload.workday_account_password || payload.password || 'Yagnesh+12345';
    const { salt, hash } = hashPassword(rawPassword);
    const profileRow = db.prepare('SELECT id FROM profiles WHERE email = ?').get(email);
    db.prepare(`
      INSERT OR IGNORE INTO users (profile_id, email, password_hash, password_salt, role, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'owner', 'active', datetime('now'), datetime('now'))
    `).run(profileRow.id, email, hash, salt);
    db.prepare('UPDATE users SET profile_id = ? WHERE email = ?').run(profileRow.id, email);
  }

  if (profilesChanged) {
    fs.writeFileSync(profilesPath, `${JSON.stringify(profiles, null, 2)}\n`);
  }

  const legacyOwner = Object.keys(profiles)[0] || '';
  if (legacyOwner) {
    const owner = db.prepare('SELECT id, uid FROM profiles WHERE email = ?').get(legacyOwner);
    migrateLegacyFilesToOwner(owner);
    migrateLegacyDiceHistoryToOwner(legacyOwner);
  }
}

function migrateLegacyFilesToOwner(owner) {
  const userDataRoot = path.join(config.dataDir, 'user-data');
  const targetDir = path.join(userDataRoot, owner.uid);
  const idDir = path.join(userDataRoot, `profile_${owner.id}`);
  if (!fs.existsSync(targetDir) && fs.existsSync(idDir)) {
    fs.renameSync(idDir, targetDir);
  }
  fs.mkdirSync(targetDir, { recursive: true });
  for (const filename of LEGACY_FILES) {
    const source = path.join(config.dataDir, filename);
    const target = path.join(targetDir, filename);
    if (fs.existsSync(source) && !fs.existsSync(target)) {
      fs.copyFileSync(source, target);
    }
  }
}

function migrateLegacyDiceHistoryToOwner(email) {
  const legacyCsv = path.join(os.homedir(), '.dice-playwright-profile', 'applied_jobs.csv');
  const targetDir = diceSessionDir(email);
  const targetCsv = path.join(targetDir, 'applied_jobs.csv');
  if (!fs.existsSync(legacyCsv) || fs.existsSync(targetCsv)) return;
  fs.mkdirSync(targetDir, { recursive: true });
  fs.copyFileSync(legacyCsv, targetCsv);
}

export function initDatabase() {
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  db = new DatabaseSync(config.dbPath);
  db.exec('PRAGMA busy_timeout = 10000');
  db.exec('PRAGMA foreign_keys = ON');
  // Workers use the schema already initialized by the API process.
  if (process.env.APPLY_RUN_WORKER === '1') return db;
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);
  migrateSchema(db);
  seedProfileAndAuth(db);
  return db;
}

export function getDb() {
  if (!db) initDatabase();
  return db;
}
