import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-gmail-persistence-'));
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.DICE_PROJECT_ROOT = tmpRoot;
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
process.env.HOME = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });

const { initDatabase } = await import('../src/db/database.js');
const { createProfile } = await import('../src/services/profileService.js');
const { profileDir } = await import('../src/lib/files.js');
const gmail = await import('../src/services/gmailProfileService.js');

initDatabase();
const admin = { role: 'admin', email: 'admin@example.test' };
const a = 'first@example.test';
const b = 'second@example.test';
createProfile({ name: 'First Customer', email: a });
createProfile({ name: 'Second Customer', email: b });

function tokenFile(email) {
  return path.join(profileDir(email), 'gmail_token.json');
}

function writeSyntheticToken(email) {
  fs.mkdirSync(profileDir(email), { recursive: true });
  fs.writeFileSync(tokenFile(email), JSON.stringify({
    token: 'synthetic-access', refresh_token: 'synthetic-refresh',
    client_id: 'synthetic-client', client_secret: 'synthetic-secret',
    scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
  }));
}

test('saved refreshable authorization survives a new backend process', () => {
  gmail.register(admin, a);
  writeSyntheticToken(a);
  assert.equal(gmail.list(admin, a)[0].state, 'authorized');
  assert.equal(gmail.list(admin, b)[0].state, 'pending');
  const script = [
    "import { initDatabase } from './src/db/database.js';",
    "import { list } from './src/services/gmailProfileService.js';",
    "initDatabase();",
    "console.log(JSON.stringify(list({ role: 'admin', email: 'admin@example.test' }, 'first@example.test')[0]));",
  ].join('\n');
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: backendRoot,
    env: { ...process.env, DICE_PROJECT_ROOT: tmpRoot, DICE_DB_PATH: path.join(tmpRoot, 'app.db'), HOME: tmpRoot },
    encoding: 'utf8',
  }).trim();
  const restarted = JSON.parse(output);
  assert.equal(restarted.state, 'authorized');
  assert.equal(restarted.has_credentials, true);
  assert.equal(restarted.authorization_in_progress, false);
  assert.equal(restarted.granted_scopes.length, 1);
  assert.equal(gmail.list(admin, b)[0].has_credentials, false);
});

test('invalid or missing token cannot appear connected', () => {
  fs.mkdirSync(profileDir(b), { recursive: true });
  fs.writeFileSync(tokenFile(b), '{invalid-json');
  assert.equal(gmail.list(admin, b)[0].state, 'pending');
  fs.writeFileSync(tokenFile(b), JSON.stringify({ token: 'short-lived', scopes: ['gmail.readonly'] }));
  assert.equal(gmail.list(admin, b)[0].state, 'pending');
  assert.equal(gmail.list(admin, b)[0].has_credentials, false);
});

test('explicit pause and revoke stay effective with saved token', () => {
  writeSyntheticToken(a);
  assert.equal(gmail.pause(admin, a).state, 'paused');
  assert.equal(gmail.list(admin, a)[0].state, 'paused');
  assert.equal(gmail.resume(admin, a).state, 'authorized');
  assert.equal(gmail.revoke(admin, a).state, 'revoked');
  assert.equal(fs.existsSync(tokenFile(a)), false);
  assert.equal(gmail.list(admin, a)[0].state, 'revoked');
});
