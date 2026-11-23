import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { config } from '../config/index.js';
import * as dataService from './dataService.js';
import * as gmailProfileService from './gmailProfileService.js';

const runFile = promisify(execFile);
const phaseDir = path.join(config.projectRoot, 'codex', '2026-10-28-recruiter-information-extraction');

function extractionError() {
  const error = new Error('Recruiter information is temporarily unavailable. Try again after syncing the inbox.');
  error.status = 502;
  return error;
}

export async function extract(user, email) {
  const profile = gmailProfileService.list(user, email)[0];
  const owner = dataService.ownerPaths(profile.gmail_address);
  const inboxDb = path.join(owner.dir, 'gmail_inbox.sqlite3');
  const recruiterDb = path.join(owner.dir, 'recruiters.sqlite3');
  if (!fs.existsSync(inboxDb)) {
    return { profile_id: profile.profile_id, records: [], messages_scanned: 0 };
  }
  try {
    const { stdout } = await runFile(config.python, [
      '-m', 'recruiter_extraction.cli',
      '--profile-id', profile.profile_id,
      '--inbox-db', inboxDb,
      '--recruiter-db', recruiterDb,
    ], {
      cwd: config.projectRoot,
      env: { ...process.env, PYTHONPATH: [phaseDir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) },
      timeout: 60_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const result = JSON.parse(stdout);
    if (result.error || result.profile_id !== profile.profile_id) throw extractionError();
    return result;
  } catch {
    throw extractionError();
  }
}
