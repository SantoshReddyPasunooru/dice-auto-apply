import {customerApplicationContext} from './customerApplicationContext.js';
import {latestPreparedJob} from '../models/jobResumePrepModel.js';
import {getEmployerAccount} from './employerAccountState.js';
import {createHash} from 'node:crypto';
import {getDb} from '../db/database.js';
import {getRunById} from '../models/applyRunModel.js';
import {getProfile} from './profileService.js';
import {answersFor} from '../models/applicationAnswerModel.js';
import {applicationProfileRevision} from './applicationProfileRevision.js';
import {runContext} from './applicationRunContext.js';
import {pendingQuestions} from './workflowQuestions.js';
import {listWorkflowAnswerReceipts} from './workflowAnswerReceipts.js';
import {listApplicationDrafts} from './applicationDraftAnswers.js';
import {pageIssues} from './applicationPageIssues.js';
import {agentDecisionHistory,failedAgentActions} from './applicationDecisionStore.js';
const sensitiveKey=/password|passwd|secret|access.?token|refresh.?token|api.?key|verification.?code|security.?code|one.?time.?code|^otp$|^credentials$/i;
export function sanitizeDecisionData(value){
 if(Array.isArray(value))return value.map(sanitizeDecisionData).filter(item=>item!==undefined);
 if(value && typeof value==='object'){
  if(sensitiveKey.test(String(value.label||'')))return undefined;
  return Object.fromEntries(Object.entries(value).filter(([key])=>!sensitiveKey.test(key)).map(([key,item])=>[key,sanitizeDecisionData(item)]).filter(([,item])=>item!==undefined));
 }
 return value;
}
export function hashDecisionState(value){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
export function decisionRevision(id){const run=getRunById(id);if(!run||run.status==='stopped')throw new Error('Task stopped');const p=getProfile(run.email);const d=getDb();let resume=null;try{resume=d.prepare('SELECT path,name,optimized,verified FROM application_resume_selection WHERE run_id=?').get(id);}catch{}return hashDecisionState([run.email,run.job_url,applicationProfileRevision(p,answersFor(p.id)),listWorkflowAnswerReceipts(id),resume,latestPreparedJob(run.job_url,run.email)?.resume_path,getEmployerAccount(run.email,new URL(run.job_url).hostname)?.state]);}
export function buildDecisionBriefing(run,observation,candidates,phase){
 const profile=getProfile(run.email),d=getDb();let resume=null,completed=[];
 try{resume=d.prepare('SELECT name,optimized,verified FROM application_resume_selection WHERE run_id=?').get(run.id);}catch{}
 try{completed=d.prepare("SELECT step,reason,created_at FROM application_run_events WHERE run_id=? AND step IN ('verified_transition','final_review','account_handoff') ORDER BY id DESC LIMIT 25").all(run.id).reverse();}catch{}
 const genericEmployer=/^(external|en-us|jobs?|careers?)$/i.test(String(run.company||''));
 const siteEmployer=new URL(run.job_url).hostname.split('.')[0];
 const visibleTitle=observation.headings?.find(heading=>heading.trim()&&!/^(career site|careers|follow us|review|my information|my experience|application questions|voluntary disclosures|self.identif|sign in)/i.test(heading.trim()));
 const job={employer:genericEmployer||!run.company?siteEmployer:run.company,employerHost:new URL(run.job_url).hostname,title:run.job_title||visibleTitle||'',titleSource:run.job_title?'Saved selected job':'Current selected page heading',url:run.job_url};
 const allowedFacts=['name','first_name','last_name','preferred_name','email','phone','address_line_1','city','state','postal_code','country','work_eligible','needs_sponsorship','work_auth','us_person_status','citizenship_countries','unrestricted_work_authorization','gender','race','hispanic','veteran_status','disability_status','current_title','years_experience','skills','school','degree','field_of_study','work_experience','education','graduation_year','country_phone_code','phone_device_type','phone_extension','address_line_2','open_to_relocation','available_to_start','current_company','linkedin_url','github_url','portfolio_url','expected_salary','over_18','non_compete'];
 return sanitizeDecisionData({goal:'Prepare only this customer’s selected job through independently checked FINAL REVIEW. NEVER SUBMIT.',phase,customerContext:customerApplicationContext(run),customer:{email:run.email,dedicatedSession:run.batch_session,confirmedFacts:Object.fromEntries(allowedFacts.filter(key=>profile[key]!=null).map(key=>[key,profile[key]]))},job,account:getEmployerAccount(run.email,new URL(run.job_url).hostname),resume,context:runContext(run),completed,answers:answersFor(profile.id),receipts:listWorkflowAnswerReceipts(run.id),drafts:listApplicationDrafts(run.id),pendingQuestions:pendingQuestions(run.id),issues:pageIssues(run.id).issues,recentDecisions:agentDecisionHistory(run.id,8),failedStrategies:failedAgentActions(run.id,observation.pageKey),page:{...observation,image:undefined},allowedActions:candidates.map(({id,action,label,source,expected,answer})=>({id,action,label,source,expected,answer}))});
}
