import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-migrate-'));
const tmpHome = path.join(tmpRoot, 'home');
const dbPath = path.join(tmpRoot, 'app.db');
fs.mkdirSync(tmpHome, { recursive: true });
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = dbPath;
process.env.HOME = tmpHome;

fs.writeFileSync(path.join(tmpRoot, 'data', 'profiles.json'), JSON.stringify({
  'owner@example.com': { name: 'Owner' },
}));
fs.mkdirSync(path.join(tmpRoot, 'data', 'user-data', 'profile_1'), { recursive: true });
fs.writeFileSync(path.join(tmpRoot, 'data', 'user-data', 'profile_1', 'recruiters.csv'), 'email\nr@x.com\n');
fs.mkdirSync(path.join(tmpHome, '.dice-playwright-profile'), { recursive: true });
fs.writeFileSync(path.join(tmpHome, '.dice-playwright-profile', 'applied_jobs.csv'), 'status\napplied\n');

const legacy = new DatabaseSync(dbPath);
legacy.exec(`
  CREATE TABLE profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT, phone TEXT, location TEXT, work_auth TEXT, years_experience INTEGER DEFAULT 0, skills TEXT, data_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE runs (id INTEGER PRIMARY KEY AUTOINCREMENT, feature TEXT NOT NULL, profile_email TEXT, pid INTEGER, status TEXT NOT NULL, command TEXT, started_at TEXT NOT NULL, ended_at TEXT);
  CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, profile_id INTEGER, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'owner', status TEXT NOT NULL DEFAULT 'active', last_login_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
  INSERT INTO profiles (email, name) VALUES ('owner@example.com', 'Owner');
  INSERT INTO users (profile_id, email, password_hash, password_salt) VALUES (1, 'kept@example.com', 'h', 's');
`);
legacy.close();

const { initDatabase } = await import('../src/db/database.js');
const db = initDatabase();

test('old databases are upgraded in place without losing rows', () => {
  const runColumns = db.prepare('PRAGMA table_info(runs)').all().map((row) => row.name);
  assert.ok(runColumns.includes('profile_id'));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'kept@example.com'").get().n, 1);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name);
  assert.ok(tables.includes('company_form_families'));
  assert.ok(tables.includes('company_apply_threads'));
  assert.ok(tables.includes('application_answers'));
});

test('legacy owner gets a uid and keeps its data folder and Dice history', () => {
  const owner = db.prepare("SELECT uid FROM profiles WHERE email = 'owner@example.com'").get();
  assert.ok(owner.uid);
  assert.ok(fs.existsSync(path.join(tmpRoot, 'data', 'user-data', owner.uid, 'recruiters.csv')));
  assert.ok(!fs.existsSync(path.join(tmpRoot, 'data', 'user-data', 'profile_1')));
  assert.ok(fs.existsSync(path.join(tmpHome, '.dice-playwright-profile-owner_example_com', 'applied_jobs.csv')));
  const saved = JSON.parse(fs.readFileSync(path.join(tmpRoot, 'data', 'profiles.json'), 'utf8'));
  assert.equal(saved['owner@example.com'].profile_uid, owner.uid);
});
