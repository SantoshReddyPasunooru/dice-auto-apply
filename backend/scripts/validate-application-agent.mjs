// Run explicitly against a previously authorized application; never submits.
import { getDb } from '../src/db/database.js';
import { startStageOne, stageWorkers, stageMonitorWorkers } from '../src/services/stageOneService.js';
import { monitorStatus } from '../src/services/stageOneMonitor.js';
import { updateRun } from '../src/models/applyRunModel.js';
const old=getDb().prepare('SELECT * FROM apply_runs WHERE id=?').get(Number(process.argv[2]));
if(!old)throw new Error('Supply the prior authorized run ID');
const run=startStageOne({role:'admin'},{email:old.email,url:old.job_url});
console.log(JSON.stringify({validationRun:run.id,status:run.status}));
const timer=setInterval(()=>{
  const current=getDb().prepare('SELECT status,error FROM apply_runs WHERE id=?').get(run.id);
  const capture=monitorStatus(run.id);
  console.log(JSON.stringify({id:run.id,...current,capturedAt:capture?.captured_at,step:capture?.step,captureOK:capture?.capture_ok}));
},10000);
setTimeout(()=>{
  clearInterval(timer);
  for(const child of stageMonitorWorkers.values())child.kill('SIGTERM');
  for(const child of stageWorkers.values())try{process.kill(-child.pid,'SIGKILL');}catch{}
  const current=getDb().prepare('SELECT status FROM apply_runs WHERE id=?').get(run.id);
  if(!['waiting','stopped','needs_input','error'].includes(current.status))updateRun(run.id,{status:'needs_input',error:'Validation time limit reached. Browser preserved; inspect before continuing.'});
  process.exit(0);
},Number(process.env.AGENT_VALIDATION_MS || 90000));
