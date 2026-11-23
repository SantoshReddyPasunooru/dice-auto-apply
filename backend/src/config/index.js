import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const srcDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(process.env.DICE_PROJECT_ROOT || path.resolve(srcDir, '../../..'));
loadEnvFile(path.join(projectRoot, '.env'));

function pythonSupportsProject(bin) {
  try {
    execFileSync(bin, ['-c', 'import playwright, docx, google.auth, googleapiclient.discovery'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function resolvePython() {
  const candidates = [process.env.PYTHON, 'python3', 'python'].filter(Boolean);
  return candidates.find(pythonSupportsProject) || 'python3';
}

export const config = {
  port: Number(process.env.PORT || 4000),
  projectRoot,
  dbPath: path.resolve(process.env.DICE_DB_PATH || path.resolve(srcDir, '../../data/app.db')),
  python: resolvePython(),
  gmailAutoSyncIntervalMs: Math.max(60_000, Number(process.env.GMAIL_AUTO_SYNC_INTERVAL_MS || 300_000)),
};

export const FEATURES = [
  'gmail_monitor',
  'linkedin_outreach',
  'linkedin_apply',
  'dice_apply',
  'handshake_apply',
  'companies_apply',
];

config.dataDir = path.join(config.projectRoot, 'data');
config.configDir = path.join(config.projectRoot, 'config');

export function dataFile(...parts) {
  return path.join(config.dataDir, ...parts);
}

export function configFile(...parts) {
  return path.join(config.configDir, ...parts);
}

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null || process.env[key] === '') process.env[key] = value;
  }
}
