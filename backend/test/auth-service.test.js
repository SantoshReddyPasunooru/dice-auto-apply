import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-auth-'));
const tmpHome = path.join(tmpRoot, 'home');
fs.mkdirSync(tmpHome, { recursive: true });
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
process.env.HOME = tmpHome;

fs.writeFileSync(path.join(tmpRoot, 'data', 'profiles.json'), JSON.stringify({
  'santoshreddypasu@gmail.com': { name: 'Santosh Reddy P' },
}, null, 2));
fs.writeFileSync(path.join(tmpRoot, 'data', 'resumes.json'), JSON.stringify({}, null, 2));

const {
  authenticateUser,
  ensureAdminAccount,
  findUserByEmail,
  findUserBySessionToken,
  hashPassword,
  logoutByToken,
  verifyPassword,
} = await import('../src/services/authService.js');

test('hashPassword and verifyPassword round-trip a password', () => {
  const { salt, hash } = hashPassword('Yagnesh+12345');

  assert.equal(typeof salt, 'string');
  assert.equal(typeof hash, 'string');
  assert.ok(salt.length > 0);
  assert.ok(hash.length > 0);
  assert.equal(verifyPassword('Yagnesh+12345', salt, hash), true);
  assert.equal(verifyPassword('wrong-password', salt, hash), false);
});

test('authenticateUser creates and revokes a session for the seeded account', () => {
  const { user, token } = authenticateUser({
    email: 'santoshreddypasu@gmail.com',
    password: 'Yagnesh+12345',
  });

  assert.equal(user.email, 'santoshreddypasu@gmail.com');
  assert.equal(typeof token, 'string');
  assert.ok(token.length > 0);
  assert.equal(findUserBySessionToken(token).email, 'santoshreddypasu@gmail.com');

  logoutByToken(token);
  assert.equal(findUserBySessionToken(token), null);
});

test('ensureAdminAccount creates admin1 with access role admin', () => {
  const created = ensureAdminAccount();
  assert.equal(created.email, 'admin1@gmail.com');
  assert.equal(created.role, 'admin');
  const { user } = authenticateUser({
    email: 'admin1@gmail.com',
    password: 'Yagnesh+12345',
  });
  assert.equal(user.role, 'admin');
  assert.equal(findUserByEmail('admin1@gmail.com').role, 'admin');
});
