import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config } from '../config/index.js';
import { readJson, writeJson } from '../lib/files.js';
import * as dataService from './dataService.js';

const BRIDGE = `
import json, sys
from automation.resume import tailor as resume_tailor

body = json.load(sys.stdin)
action = body.get("action")
if action == "employers":
    print(json.dumps(resume_tailor.known_employer_names()))
elif action == "preview":
    fields = resume_tailor.preview(
        target_company=body.get("company", ""),
        jd_text=body.get("jd_text", ""),
        job_title_hint=body.get("job_title", ""),
        client_name_override=body.get("client_name") or None,
    )
    print(json.dumps(fields))
elif action == "finalize":
    result = resume_tailor.finalize(
        body.get("fields") or {},
        output_subfolder=body.get("output_subfolder") or None,
    )
    print(json.dumps(result))
else:
    raise SystemExit("unknown action")
`;

function callPython(payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.python, ['-c', BRIDGE], {
      cwd: config.projectRoot,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        const error = new Error(stderr.trim() || stdout.trim() || `Resume tailor exited ${code}`);
        error.status = 500;
        reject(error);
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        const error = new Error('Resume tailor returned invalid JSON');
        error.status = 500;
        reject(error);
      }
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export function employers() {
  return callPython({ action: 'employers' });
}

export function history(email) {
  const historyFile = dataService.ownerPaths(email).tailorHistory;
  const history = readJson(historyFile, {});
  return Object.entries(history)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([company, clientName]) => ({ company, client_name: clientName }));
}

export function preview(body) {
  const company = String(body.company || '').trim();
  const jdText = String(body.jd_text || '').trim();
  if (!company || !jdText) {
    const error = new Error('company and jd_text are required');
    error.status = 400;
    throw error;
  }
  return callPython({
    action: 'preview',
    company,
    jd_text: jdText,
    job_title: String(body.job_title || '').trim(),
    client_name: String(body.client_name || '').trim(),
  });
}

export function finalize(email, body) {
  const fields = body.fields || {};
  if (!fields.target_company) {
    const error = new Error('fields.target_company is required');
    error.status = 400;
    throw error;
  }
  return callPython({
    action: 'finalize',
    fields,
    output_subfolder: String(body.output_subfolder || '').trim(),
  }).then((result) => {
    const historyFile = dataService.ownerPaths(email).tailorHistory;
    fs.mkdirSync(path.dirname(historyFile), { recursive: true });
    const history = readJson(historyFile, {});
    const key = String(body.output_subfolder || '').trim()
      ? `${fields.target_company}/${String(body.output_subfolder || '').trim()}`
      : fields.target_company;
    history[key] = fields.client_name || result.client_name || '';
    writeJson(historyFile, history);
    return result;
  });
}
