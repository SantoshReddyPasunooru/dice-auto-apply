import { getDb } from '../db/database.js';

export function getCredential(customerId, domain) {
  return getDb().prepare(
    'SELECT * FROM customer_credentials WHERE customer_id = ? AND company_domain = ?',
  ).get(customerId, domain) || null;
}

export function upsertCredential(customerId, domain, loginEmail, password) {
  getDb().prepare(`
    INSERT INTO customer_credentials (customer_id, company_domain, login_email, password, created_at, last_used_at)
    VALUES (?, ?, ?, ?, datetime('now','localtime'), datetime('now','localtime'))
    ON CONFLICT(customer_id, company_domain) DO UPDATE SET
      login_email   = excluded.login_email,
      password      = excluded.password,
      last_used_at  = datetime('now','localtime')
  `).run(customerId, domain, loginEmail, password);
}

export function touchCredential(customerId, domain) {
  getDb().prepare(
    "UPDATE customer_credentials SET last_used_at = datetime('now','localtime') WHERE customer_id = ? AND company_domain = ?",
  ).run(customerId, domain);
}

export function listCredentials(customerId) {
  return getDb().prepare(
    'SELECT * FROM customer_credentials WHERE customer_id = ? ORDER BY company_domain',
  ).all(customerId);
}

export function deleteCredential(id) {
  getDb().prepare('DELETE FROM customer_credentials WHERE id = ?').run(id);
}
