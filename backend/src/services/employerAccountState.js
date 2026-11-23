import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '../config/index.js';
import { getDb } from '../db/database.js';
function database() {
  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS employer_account_states (
    customer_email TEXT NOT NULL, employer TEXT NOT NULL,
    state TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(customer_email, employer)
  )`);
  return db;
}
function keys(email, employer) { return [email.trim().toLowerCase(), employer.toLowerCase()]; }
export function accountWasAttempted(email, employer) {
  const [customer, domain] = keys(email, employer);
  const db = database();
  if (db.prepare('SELECT 1 FROM employer_account_states WHERE customer_email=? AND employer=?').get(customer, domain)) return true;
  const old = path.join(config.projectRoot, 'data', 'employer-accounts', createHash('sha256').update(`${customer}|${domain}`).digest('hex') + '.json');
  if (!fs.existsSync(old)) return false;
  db.prepare("INSERT OR IGNORE INTO employer_account_states(customer_email,employer,state) VALUES (?,?,'creation_requested')").run(customer, domain);
  return true;
}
export function reserveAccountCreation(email, employer) {
  if (accountWasAttempted(email, employer)) return false;
  return database().prepare("INSERT OR IGNORE INTO employer_account_states(customer_email,employer,state) VALUES (?,?,'creation_requested')").run(...keys(email, employer)).changes === 1;
}
export function markEmployerAccount(email, employer, state) {
  database().prepare(`INSERT INTO employer_account_states(customer_email,employer,state) VALUES (?,?,?)
    ON CONFLICT(customer_email,employer) DO UPDATE SET state=excluded.state,updated_at=CURRENT_TIMESTAMP`).run(...keys(email, employer), state);
}
export function getEmployerAccount(email, employer) {
  accountWasAttempted(email, employer);
  return database().prepare('SELECT * FROM employer_account_states WHERE customer_email=? AND employer=?').get(...keys(email, employer)) || null;
}
export function reserveVerificationResend(email, employer) {
  const db = database();
  db.exec('CREATE TABLE IF NOT EXISTS employer_verification_resends(customer_email TEXT, employer TEXT, requested_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(customer_email,employer))');
  return db.prepare('INSERT OR IGNORE INTO employer_verification_resends(customer_email,employer) VALUES (?,?)').run(...keys(email, employer)).changes === 1;
}
// Explicitly authorized recovery for an uncertain/failed original creation.
export function reserveAccountCreationRecovery(email, employer) {
  const db = database();
  db.exec('CREATE TABLE IF NOT EXISTS employer_creation_recovery(customer_email TEXT, employer TEXT,requested_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(customer_email,employer))');
  return db.prepare('INSERT OR IGNORE INTO employer_creation_recovery(customer_email,employer) VALUES (?,?)').run(...keys(email, employer)).changes === 1;
}
