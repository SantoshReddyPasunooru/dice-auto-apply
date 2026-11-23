import {createHash} from 'node:crypto';
import {getDb} from '../db/database.js';
export function claimChangedPageRecovery(runId,pageKey,profileRevision){
 let workflow=pageKey;try{const [path,,progress]=JSON.parse(pageKey);workflow=JSON.stringify([path,progress]);}catch{}
 const key=createHash('sha256').update(JSON.stringify([workflow,profileRevision])).digest('hex');
 const d=getDb();d.exec('CREATE TABLE IF NOT EXISTS application_changed_page_recovery(run_id INTEGER,recovery_key TEXT,attempts INTEGER,PRIMARY KEY(run_id,recovery_key))');
 return d.prepare('INSERT INTO application_changed_page_recovery VALUES (?,?,1) ON CONFLICT(run_id,recovery_key) DO UPDATE SET attempts=attempts+1 WHERE attempts<2 RETURNING attempts').get(runId,key)?.attempts||0;
}
