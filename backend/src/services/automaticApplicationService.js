import {scheduleApplicationWorker} from './applicationWorkerQueue.js';
import { registerApplicationWorker } from './applicationWorkerRegistry.js';
import { fork } from 'node:child_process';
import { stageWorkers } from './stageOneService.js';
import { getRunById, updateRun } from '../models/applyRunModel.js';
import { getDb } from '../db/database.js';
export function startAutomaticApplication(id) {
  const run=getRunById(id);
  if(!run||['stopped','waiting','needs_input'].includes(run.status)||stageWorkers.has(id)) return;
  const db=getDb();
  db.exec('CREATE TABLE IF NOT EXISTS automatic_application_progress(run_id INTEGER PRIMARY KEY,page INTEGER,signature TEXT)');
  db.prepare('INSERT OR IGNORE INTO automatic_application_progress(run_id,page,signature) VALUES (?,0,?)').run(id,'');
  scheduleApplicationWorker(id,()=>{
  const child=fork(new URL('./automaticApplicationWorker.js',import.meta.url),[],{execArgv:[],detached:true,stdio:['ignore','inherit','inherit','ipc'],env:{...process.env,APPLY_RUN_WORKER:'1'}});
  stageWorkers.set(id,child);
  registerApplicationWorker(id,'controller',child);
  child.once('exit',code=>{if(stageWorkers.get(id)===child)stageWorkers.delete(id);if(code&&getRunById(id)?.status!=='stopped')updateRun(id,{status:'needs_input',error:'Automatic filling was interrupted; saved profile and progress are preserved.'});});
  child.once('error',()=>{stageWorkers.delete(id);updateRun(id,{status:'needs_input',error:'Could not start automatic application worker.'});});
  child.send({id});
  return child;
  },{isStopped:()=>['stopped','waiting','needs_input'].includes(getRunById(id)?.status),onQueued:()=>updateRun(id,{status:'opening',error:'Queued for available browser capacity; screenshots continue.'}),onError:error=>updateRun(id,{status:'needs_input',error:error.message})});
}
