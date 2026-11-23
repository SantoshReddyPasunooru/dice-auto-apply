import {getDb} from '../db/database.js';
import {createHash} from 'node:crypto';
const questionKey=label=>createHash('sha256').update(String(label).replace(/\*/g,'').replace(/\s+/g,' ').trim().toLowerCase()).digest('hex');
function db(){const d=getDb();d.exec('CREATE TABLE IF NOT EXISTS workflow_answer_receipts(run_id INTEGER,question_key TEXT,label TEXT,value TEXT,options TEXT,state TEXT DEFAULT \'saved\',reason TEXT,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(run_id,question_key))');return d;}
export function recordWorkflowAnswer(id,question,value){db().prepare('INSERT INTO workflow_answer_receipts(run_id,question_key,label,value,options,state) VALUES (?,?,?,?,?,?) ON CONFLICT(run_id,question_key) DO UPDATE SET label=excluded.label,value=excluded.value,options=excluded.options,state=excluded.state,reason=NULL,updated_at=CURRENT_TIMESTAMP').run(id,questionKey(question.label),question.label,String(value),JSON.stringify(question.options||[]),'saved');}
export function workflowAnswerReceipt(id,label){return db().prepare('SELECT * FROM workflow_answer_receipts WHERE run_id=? AND question_key=?').get(id,questionKey(label));}
export function updateWorkflowAnswerReceipt(id,label,verified,reason='',expectedValue){db().prepare('UPDATE workflow_answer_receipts SET state=?,reason=?,updated_at=CURRENT_TIMESTAMP WHERE run_id=? AND question_key=? AND value=?').run(verified?'verified':'application_failed',reason,id,questionKey(label),String(expectedValue));}
export function listWorkflowAnswerReceipts(id){return db().prepare('SELECT label,value,state,reason,updated_at FROM workflow_answer_receipts WHERE run_id=? ORDER BY updated_at').all(id);}
export function filterRepeatedQuestions(id,questions){
 return questions.filter(question=>{
   const receipt=workflowAnswerReceipt(id,question.label);
   if(!receipt)return !(question.kind==='selection' && question.savedValue!=null && question.options?.includes(String(question.savedValue)));
   // A genuinely changed option set can require a new choice. Otherwise preserve
   // the submitted answer and report control failure rather than asking it again.
   return question.options?.length>0 && !question.options.includes(receipt.value);
 });
}
