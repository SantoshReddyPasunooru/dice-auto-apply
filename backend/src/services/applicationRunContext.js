import { getDb } from '../db/database.js';
function db(){const database=getDb();database.exec('CREATE TABLE IF NOT EXISTS application_run_events(id INTEGER PRIMARY KEY,run_id INTEGER,step TEXT,reason TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)');return database;}
export function recordRunStep(runId,step,reason){db().prepare('INSERT INTO application_run_events(run_id,step,reason) VALUES (?,?,?)').run(runId,step,reason);}
export function runContext(run){return {goal:'Prepare this customer’s selected application through final review. Never submit.',customer:run.email,job:run.job_title,employer:run.company,url:run.job_url,status:run.status,recentSteps:db().prepare('SELECT step,reason,created_at FROM application_run_events WHERE run_id=? ORDER BY id DESC LIMIT 12').all(run.id).reverse()};}
