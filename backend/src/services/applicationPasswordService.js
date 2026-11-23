import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { config } from '../config/index.js';
function files(email) {
  const dir = path.join(config.projectRoot, 'data', 'application-secrets');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keyFile = path.join(dir, 'key');
  try { fs.writeFileSync(keyFile, randomBytes(32), { flag: 'wx', mode: 0o600 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  return { key: fs.readFileSync(keyFile), file: path.join(dir, createHash('sha256').update(email.toLowerCase()).digest('hex') + '.json') };
}
export function saveApplicationPassword(email, password, scope = 'default') {
  if (!password || password.length > 256) throw new Error('Enter a password of 1–256 characters.');
  const { key, file } = files(email);
  const entries = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
  entries[scope] = { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') };
  fs.writeFileSync(file, JSON.stringify(entries), { mode: 0o600 });
}
export function getApplicationPassword(email, scope = 'default') {
  const { key, file } = files(email);
  const entry = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8'))[scope] : null;
  if (!entry) return '';
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(entry.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(entry.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(entry.data, 'base64')), decipher.final()]).toString('utf8');
}
export function applicationPasswordRevision(email, scope = 'default') {
  const { file } = files(email);
  if (!fs.existsSync(file)) return '';
  const entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  const entry = entries[scope] || entries.default;
  return entry ? createHash('sha256').update(JSON.stringify(entry)).digest('hex') : '';
}
