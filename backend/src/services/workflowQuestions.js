import {profileFactUpdates} from './profileFactUpdates.js';
import {saveProfile} from './profileService.js';
import {recordWorkflowAnswer,filterRepeatedQuestions,workflowAnswerReceipt} from './workflowAnswerReceipts.js';
import { answerScope, saveScopedAnswer } from './scopedApplicationAnswers.js';
import { proposeJobAnswers } from './jobAnswerFill.js';
import { chatOllama } from './ollamaChat.js';
import { extractResumeText } from './resumeText.js';
import { answersFor } from '../models/applicationAnswerModel.js';
import { getDb } from '../db/database.js';
import { getRunById, updateRun } from '../models/applyRunModel.js';
import { listCustomers } from './profileService.js';
import { upsertAnswers } from '../models/applicationAnswerModel.js';
function database() {
  const db = getDb();
  db.exec('CREATE TABLE IF NOT EXISTS workflow_pending_questions(run_id INTEGER PRIMARY KEY, questions TEXT NOT NULL)');
  return db;
}
export function pendingQuestions(id) {
  const row = database().prepare('SELECT questions FROM workflow_pending_questions WHERE run_id=?').get(Number(id));
  return row ? filterRepeatedQuestions(Number(id),JSON.parse(row.questions)) : [];
}
export function setPendingQuestions(id, questions) {
  database().prepare('INSERT INTO workflow_pending_questions(run_id,questions) VALUES (?,?) ON CONFLICT(run_id) DO UPDATE SET questions=excluded.questions').run(Number(id),JSON.stringify(filterRepeatedQuestions(Number(id),questions)));
}
export function saveWorkflowAnswers(user, id, answers) {
  if (user?.role !== 'admin') throw Object.assign(new Error('Admin access required'),{status:403});
  const run=getRunById(Number(id));
  if (!run || run.status==='stopped') throw new Error('Task is stopped or unavailable');
  const person=listCustomers().find((customer)=>customer.email===run.email);
  if (!person) throw new Error('Customer not found');
  const questions=pendingQuestions(id);
  const rows=[];
  for (const [label,raw] of Object.entries(answers || {})) {
    const question=questions.find((item)=>item.label===label);
    if(!question){const receipt=workflowAnswerReceipt(Number(id),label);if(receipt?.value===String(raw).trim())continue;throw new Error('Question changed; review the current questions');}
    const value=String(raw).trim();
    if (!value) continue;
    if (value.length>500) throw new Error(`${label}: use 500 characters or fewer`);
    if (question.options?.length && !question.options.includes(value)) throw new Error(`${label}: choose one of the listed options`);
    rows.push({label,value,source:'human'});
  }
  if(!rows.length && Object.entries(answers||{}).length && Object.entries(answers).every(([label,value])=>workflowAnswerReceipt(Number(id),label)?.value===String(value).trim()))return {saved:0,remaining:pendingQuestions(id),alreadySaved:true,resuming:!['needs_input','error','waiting','stopped'].includes(run.status)};
  if (!rows.length) throw new Error('Enter at least one answer');
  for (const row of rows){saveScopedAnswer(person.id,run,row.label,row.value);recordWorkflowAnswer(run.id,questions.find(question=>question.label===row.label),row.value);}
  const profilePatch=profileFactUpdates(person,run,rows,questions);
  if(Object.keys(profilePatch).length)saveProfile(person.email,profilePatch);
  upsertAnswers(person.id,rows.filter(row=>answerScope(run,row.label)==='customer' && !/^(from|to(?: \(actual or expected\))?|start date|end date)$/i.test(row.label)),'human');
  setPendingQuestions(id,questions.filter((question)=>!rows.some((row)=>row.label===question.label)));
  const remaining=pendingQuestions(id);
  if(!remaining.length) {
    updateRun(run.id,{status:'continuing',error:'Answers saved. Automatic filling will resume when this profile is available.'});
  }
  return {saved:rows.length,remaining,resuming:!remaining.length};
}

export async function proposeWorkflowAnswers(user,id) {
  if(user?.role!=='admin') throw Object.assign(new Error('Admin access required'),{status:403});
  const run=getRunById(Number(id));
  const person=run && listCustomers().find(customer=>customer.email===run.email);
  if(!person || run.status==='stopped') throw new Error('Customer task unavailable');
  const questions=pendingQuestions(id).map(question=>({...question,role:question.options?.length?'combobox':'textbox'}));
  const proposed=await proposeJobAnswers({questions,profile:person,resumeText:extractResumeText(person.default_resume||person.resume_path),savedAnswers:answersFor(person.id),chat:chatOllama});
  return {answers:proposed.answers||{},warning:proposed.warning||'',reviewRequired:true};
}
