import { spawnSync } from 'node:child_process';
import { getDb } from '../db/database.js';
function db(){const database=getDb();database.exec('CREATE TABLE IF NOT EXISTS application_worker_registry(run_id INTEGER,kind TEXT,pid INTEGER,PRIMARY KEY(run_id,kind))');return database;}
export function registerApplicationWorker(id,kind,child){
  db().prepare('INSERT INTO application_worker_registry(run_id,kind,pid) VALUES (?,?,?) ON CONFLICT(run_id,kind) DO UPDATE SET pid=excluded.pid').run(id,kind,child.pid);
  child.once('exit',()=>db().prepare('DELETE FROM application_worker_registry WHERE run_id=? AND kind=? AND pid=?').run(id,kind,child.pid));
}
export function terminateInterruptedWorkers(){
  for(const row of db().prepare('SELECT * FROM application_worker_registry').all()) {
    const command=spawnSync('ps',['-p',String(row.pid),'-o','command='],{encoding:'utf8'});
    if(command.status!==0 || !/(?:stageOneWorker|stageOneMonitorWorker|automaticApplicationWorker|runScreenshotWorker)\.js(?:\s|$)/.test(command.stdout || ''))continue;
    try {process.kill(-row.pid,'SIGKILL');} catch(error){if(error.code!=='ESRCH')throw error;}
  }
  db().exec('DELETE FROM application_worker_registry');
}
