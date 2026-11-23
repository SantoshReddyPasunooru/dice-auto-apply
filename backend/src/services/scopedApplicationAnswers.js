import {declarationKey} from './applicationDeclarations.js';
import { getDb } from '../db/database.js';
import { questionKey } from '../models/applicationAnswerModel.js';
export function answerScope(run, label) {
  // Employer declarations stay with the employer; job-specific motivation stays with the job.
  const employer = new URL(run.job_url).hostname.toLowerCase();
  if (/^(from|to(?: \(actual or expected\))?|start date|end date)$/i.test(label))return `job:${employer}:${new URL(run.job_url).pathname}`;
  if (/agreement or policy.*employer|non.compete|non.solicit/i.test(label))return `employer:${employer}`;
  if (/meet.*preferred qualifications/i.test(label))return `job:${employer}:${new URL(run.job_url).pathname}`;
  if (/consent|terms|privacy|acknowledge|agree|attest|certif|why.*(role|position|job)|salary|compensation|requisition/i.test(label)) return `job:${employer}:${new URL(run.job_url).pathname}`;
  if (/opt.in|sms|whatsapp|ever.*(employed|worked)|previous.*(employee|employment)|affiliate|subsidiar|relative|conflict.*interest/i.test(label)) return `employer:${employer}`;
  return 'customer';
}
function db() {
  const database = getDb();
  database.exec('CREATE TABLE IF NOT EXISTS scoped_application_answers(profile_id INTEGER,scope TEXT,question_key TEXT,label TEXT,value TEXT,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(profile_id,scope,question_key))');
  return database;
}
export function scopedAnswer(profileId, run, label) {
  const scope=answerScope(run,label);const exact=db().prepare('SELECT value FROM scoped_application_answers WHERE profile_id=? AND scope=? AND question_key=?').get(profileId,scope,questionKey(label))?.value;if(exact!==undefined)return exact;
  const intent=declarationKey(label);if(!intent)return undefined;const values=[...new Set(db().prepare('SELECT label,value FROM scoped_application_answers WHERE profile_id=? AND scope=?').all(profileId,scope).filter(row=>declarationKey(row.label)===intent).map(row=>row.value))];return values.length===1?values[0]:undefined;
}
export function saveScopedAnswer(profileId, run, label, value) {
  db().prepare('INSERT INTO scoped_application_answers(profile_id,scope,question_key,label,value) VALUES (?,?,?,?,?) ON CONFLICT(profile_id,scope,question_key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP').run(profileId,answerScope(run,label),questionKey(label),label,String(value));
}

export function legacyEmployerAnswerAllowed(run,label) {
  if(!answerScope(run,label).startsWith('employer:'))return false;
  const tokens=[new URL(run.job_url).hostname.split('.')[0],...String(run.company || '').toLowerCase().split(/[^a-z0-9]+/)];
  return tokens.filter(token=>token.length>=3 && !['health','careers','external','jobs','company'].includes(token)).some(token=>String(label).toLowerCase().split(/[^a-z0-9]+/).includes(token));
}
