import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DICE_PROJECT_ROOT=fs.mkdtempSync(path.join(os.tmpdir(),'answer-receipts-'));
fs.mkdirSync(path.join(process.env.DICE_PROJECT_ROOT,'data'),{recursive:true});
process.env.DICE_DB_PATH=path.join(process.env.DICE_PROJECT_ROOT,'test.db');
const {recordWorkflowAnswer,workflowAnswerReceipt,updateWorkflowAnswerReceipt,filterRepeatedQuestions}=await import('../src/services/workflowAnswerReceipts.js');
const {setPendingQuestions,pendingQuestions}=await import('../src/services/workflowQuestions.js');
const {getDb}=await import('../src/db/database.js');
const ethnicity={label:'Ethnicity',kind:'selection',options:['A','B']};
test('saved answers cannot be recreated as missing questions after a capture or stale worker write',()=>{
 recordWorkflowAnswer(1,ethnicity,'A');
 setPendingQuestions(1,[ethnicity,{label:'Veterans',options:['Yes','No']}]);
 assert.deepEqual(pendingQuestions(1).map(q=>q.label),['Veterans']);
 getDb().prepare('UPDATE workflow_pending_questions SET questions=? WHERE run_id=1').run(JSON.stringify([ethnicity]));
 assert.deepEqual(pendingQuestions(1),[],'even an older in-flight publisher cannot resurrect the question');
});
test('browser selection failure preserves the submitted answer and reports failure without asking again',()=>{
 recordWorkflowAnswer(2,ethnicity,'A');updateWorkflowAnswerReceipt(2,'Ethnicity',false,'The control did not accept the choice','A');
 assert.equal(workflowAnswerReceipt(2,'Ethnicity').value,'A');
 assert.equal(workflowAnswerReceipt(2,'Ethnicity').state,'application_failed');
 assert.deepEqual(filterRepeatedQuestions(2,[ethnicity]),[]);
});
test('changed options can require a new answer without discarding the prior receipt',()=>{
 recordWorkflowAnswer(3,ethnicity,'A');
 const changed={...ethnicity,options:['B','C']};assert.equal(filterRepeatedQuestions(3,[changed]).length,1);
 assert.equal(workflowAnswerReceipt(3,'Ethnicity').value,'A');
});
test('a stale fill result cannot verify a newer user answer',()=>{
 recordWorkflowAnswer(4,ethnicity,'A');recordWorkflowAnswer(4,ethnicity,'B');
 updateWorkflowAnswerReceipt(4,'Ethnicity',true,'','A');assert.equal(workflowAnswerReceipt(4,'Ethnicity').state,'saved');
 updateWorkflowAnswerReceipt(4,'Ethnicity',true,'','B');assert.equal(workflowAnswerReceipt(4,'Ethnicity').state,'verified');
});
test('receipts are isolated by run and do not collide on long shared question prefixes',()=>{
 const prefix='A long question '.repeat(12);recordWorkflowAnswer(5,{label:prefix+'one'},'Yes');recordWorkflowAnswer(5,{label:prefix+'two'},'No');
 assert.equal(workflowAnswerReceipt(5,prefix+'one').value,'Yes');assert.equal(workflowAnswerReceipt(5,prefix+'two').value,'No');assert.equal(workflowAnswerReceipt(6,prefix+'one'),undefined);
});
test('an already-known valid option is a control failure, not another missing-answer prompt',()=>{
 assert.deepEqual(filterRepeatedQuestions(9,[{...ethnicity,savedValue:'A'}]),[]);
 assert.equal(filterRepeatedQuestions(9,[{...ethnicity,savedValue:'Other wording'}]).length,1);
 assert.equal(filterRepeatedQuestions(9,[{label:'Unknown personal fact',kind:'missing',options:[]}]).length,1);
});
test('saving a partial answer is durable and duplicate saves are idempotent',async()=>{
 const {createProfile}=await import('../src/services/profileService.js');
 const {getRunById,updateRun}=await import('../src/models/applyRunModel.js');
 const {saveWorkflowAnswers}=await import('../src/services/workflowQuestions.js');
 const person=createProfile({name:'Receipt Test',email:'receipt-test@example.com'});
 getDb().prepare('INSERT INTO apply_runs(id,email,job_url,batch_session) VALUES (1000,?,?,?)').run(person.email,'https://example.com/job','stage1-receipt-test');
 const run=getRunById(1000);
 updateRun(run.id,{status:'needs_input'});
 setPendingQuestions(run.id,[ethnicity,{label:'Veterans',options:['Yes','No']}]);
 const result=saveWorkflowAnswers({role:'admin'},run.id,{Ethnicity:'A'});
 assert.deepEqual(result.remaining.map(q=>q.label),['Veterans']);
 const repeated=saveWorkflowAnswers({role:'admin'},run.id,{Ethnicity:'A'});
 assert.equal(repeated.alreadySaved,true);assert.equal(repeated.saved,0);
 setPendingQuestions(run.id,[ethnicity,{label:'Veterans',options:['Yes','No']}]);
 assert.deepEqual(pendingQuestions(run.id).map(q=>q.label),['Veterans']);
});
