import {enterApplicationTrace,timed,performanceFlags} from './applicationPerformance.js';
import {setPendingQuestions} from './workflowQuestions.js';
import {makeDecisionCandidate,performApplicationDecision} from './applicationDecisionService.js';
import {executeBrowserCommand} from './browserOwnership.js';
import {recoverInterruptedAgentDecisions} from './applicationDecisionStore.js';
import {applicationResume} from './applicationResume.js';
import {returnToResumePage} from './applicationResumeRepair.js';
import {listCustomers} from './profileService.js';
import {setPageIssues} from './applicationPageIssues.js';
import { recordRunStep } from './applicationRunContext.js';
import { getRunById, updateRun } from '../models/applyRunModel.js';
import { getDb } from '../db/database.js';
import { approveStageOneAction } from './stageOneActions.js';
import { captureStageOneMonitor, monitorStatus } from './stageOneMonitor.js';
import { prepareApplication } from './applicationController.js';
import { runCli } from './playbookFill.js';
const user={role:'admin'};
function inspect(run,resume){
  const result=runCli([`-s=${run.batch_session}`,'run-code',`async page => {
    if(new URL(page.url()).origin!==${JSON.stringify(new URL(run.job_url).origin)}) throw new Error('Employer page changed');
    const headings=await page.getByRole('heading').allTextContents();
    const active=await page.locator('[aria-current="step"],[data-automation-id="progressBarActiveStep"]').allTextContents();
    const submit=page.getByRole('button',{name:/^submit(?: application)?$/i}).filter({visible:true});
    const controls=await page.locator('input:not([type="hidden"]),select,textarea,button[aria-haspopup="listbox"]').count();
    const errors=await page.locator('[aria-invalid="true"]:visible').count();
    const body=await page.locator('body').innerText();
    const start=body.toLowerCase().indexOf('resume/cv');
    const resumeText=start>=0?body.slice(start).split(String.fromCharCode(10)+'Websites')[0]:'';
    const resumeVerified=resumeText.includes(${JSON.stringify(resume?.name || '__missing_resume__')});
    const alreadyApplied=/you.?.?ve already applied|already applied for this job/i.test(body);
    return {resumeVerified,signature:JSON.stringify([new URL(page.url()).pathname,headings,active]),review:await submit.count()>0,controls,errors,alreadyApplied};
  }`]);
  return JSON.parse(result.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1]||'null');
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function active(id) {const run=getRunById(id);if(!run||run.status==='stopped')throw new Error('Task stopped');return run;}
async function capture(run) {
  if(performanceFlags().fastPath){const cached=monitorStatus(run.id),age=Date.now()-Date.parse((cached?.captured_at||'').replace(' ','T')+'Z');if(cached?.capture_ok&&cached.capture_page_key&&age>=0&&age<5000){const response=runCli([`-s=${run.batch_session}`,'run-code',`async page=>JSON.stringify([new URL(page.url()).pathname,await page.getByRole('heading').allTextContents(),await page.locator('[aria-current="step"],[data-automation-id="progressBarActiveStep"]').allTextContents()])`]);const key=JSON.parse(response.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1]||'null');if(key===cached.capture_page_key)return {captured:true,capturedAt:cached.captured_at,pageKey:cached.capture_page_key,reused:true};}}
  for(let attempt=0;attempt<5;attempt++) {const frame=await captureStageOneMonitor({run:active(run.id),runCli,captureOnly:true});if(frame.captured)return frame;await pause(250);}
  throw new Error('Current browser capture is unavailable; no navigation attempted.');
}
process.once('message',async({id})=>{
  enterApplicationTrace(id);
  try {
    recoverInterruptedAgentDecisions(id);
    const execute=async code=>{active(id);const result=await timed('browser.command',()=>executeBrowserCommand(active(id).batch_session,code));return JSON.parse(result.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1] || 'null');};
    const run=active(id),person=listCustomers().find(person=>person.email===run.email);
    if (run.tab_index != null) {
      const selected = runCli([`-s=${run.batch_session}`, 'tab-select', String(run.tab_index)]);
      if (selected.status !== 0 || /### Error/.test(selected.stdout)) throw new Error('Could not select the application tab.');
    }
    let selectedResume=applicationResume(run,person);
    getDb().exec('CREATE TABLE IF NOT EXISTS application_agent_resume_repairs(run_id INTEGER,name TEXT,PRIMARY KEY(run_id,name))');
    await prepareApplication({
      isStopped:()=>!getRunById(id)||getRunById(id).status==='stopped',
      observe:async()=>{selectedResume=applicationResume(active(id),listCustomers().find(person=>person.email===run.email));let current=inspect(active(id),selectedResume);
        // Confirmed live (Everest, AI Engineer): a job already applied to in an earlier
        // session lands here with no form controls, no Submit button, and no Next/Save-
        // and-Continue action available either -- nothing for observe/fill/advance below
        // to ever act on, so without an explicit check the loop just sat re-observing the
        // same unchanging page indefinitely rather than erroring or reporting anything.
        // This is a genuine terminal state, not a stall to retry past.
        if(current.alreadyApplied) throw new Error('Workday reports this application was already submitted in an earlier session (the page shows "You\'ve already applied for this job"). Nothing left for the bot to do here -- verify in "View My Applications" and mark this job done if so.');
        if(current.review && !current.resumeVerified) {
          if(!getDb().prepare('INSERT OR IGNORE INTO application_agent_resume_repairs(run_id,name) VALUES (?,?)').run(id,selectedResume.name).changes){setPageIssues(id,current.signature,[{label:'Resume/CV',reason:'The selected resume is still missing from final review',kind:'upload'}]);throw new Error('Resume/CV is missing from final review. Submission remains blocked.');}
          recordRunStep(id,'repair_resume','Final review did not contain the selected resume; returning to the upload page once.');
          updateRun(id,{status:'filling',error:'Repairing the missing resume attachment before final review.'});
          await performApplicationDecision({run:active(id),phase:'repair',execute,candidates:[makeDecisionCandidate('repair_resume','Repair the missing selected resume',{source:'Final review filename check',expected:'Return to the resume upload page without submitting'})]},
            (candidate,guardedExecute)=>guardedExecute(`async page=>(${returnToResumePage.toString()})(page,${JSON.stringify(new URL(run.job_url).origin)})`),
            async result=>({ok:result===true && !inspect(active(id),selectedResume).review,reason:result?'Resume upload page reopened':'Could not return to the resume page'}));
          current=inspect(active(id),selectedResume);
        }
        recordRunStep(id,'inspect_page',current?.signature || 'No page information');return current;},
      fill:async()=>{try{const frame=await capture(active(id));return await approveStageOneAction(user,id,'fill_profile',frame.capturedAt,true,frame.pageKey);}catch(error){if(['AGENT_STALE','AGENT_TASK_CHANGED'].includes(error.code)){setPendingQuestions(id,[]);setPageIssues(id,inspect(active(id),selectedResume).signature,[]);return {verified:false,rescan:true,unresolved:[{label:'Page changed',reason:'Refreshing page and confirmed answers before another decision.'}]};}throw error;}},
      advance:async()=>{
        const run=active(id),fresh=await capture(run),available=monitorStatus(id).actions;
        const next=available.includes('save_continue')?'save_continue':available.includes('next_page')?'next_page':null;
        if(!next)throw new Error('No safe Next action found. Review the current page.');
        recordRunStep(id,'advance_page','Independent checks passed; choose the non-submitting Next action once.');
        const before=inspect(run,selectedResume);let verifiedAfter;
        await performApplicationDecision({run,phase:'navigation',execute,candidates:[makeDecisionCandidate('next_page',next==='save_continue'?'Save and Continue':'Next page',{source:'All required fields independently checked',expected:'A different application page opens without validation errors'})]},
          async(candidate,guardedExecute,decision)=>{return approveStageOneAction(user,id,next,fresh.capturedAt,true,decision.pageKey);},
          async()=>{for(let poll=0;poll<12;poll++){await pause(500);const after=inspect(active(id),selectedResume);if(after.errors)return {ok:false,reason:'The website reports validation errors'};if(after.signature!==before.signature){verifiedAfter=after;return {ok:true,reason:'New application page independently confirmed'};}}throw new Error('Next did not open a new verified page; no repeat click was made.');});
        if(performanceFlags().singleTransition)return {verifiedTransition:true,beforeSignature:before.signature,after:verifiedAfter};
      },
      checkpoint:async after=>{
        getDb().prepare('INSERT INTO automatic_application_progress(run_id,page,signature) VALUES (?,?,?) ON CONFLICT(run_id) DO UPDATE SET page=automatic_application_progress.page+1,signature=excluded.signature').run(id,1,after.signature);
        recordRunStep(id,'verified_transition',after.signature);
      },
      report:async(state,details)=>{
        active(id);
        if(state==='review') {
          await performApplicationDecision({run:active(id),phase:'review',execute,candidates:[makeDecisionCandidate('stop_review','Stop at final review',{source:'Live review page and selected resume filename check',expected:'Review remains open, correct selected filename is visible, no Submit clicked'})]},async()=>true,async()=>{const current=inspect(active(id),selectedResume);return {ok:current.review && current.resumeVerified && !current.errors,reason:'Live final review and selected resume independently checked'};});
          recordRunStep(id,'final_review','Live final review and selected resume verified; no Submit clicked.');updateRun(id,{status:'waiting',error:'Final review reached. Review every answer and AI draft, then submit manually. The bot will not submit.'});
        }
        else if(state==='needs_input') updateRun(id,{status:'needs_input',error:`Needs attention: ${(details?.unresolved||[]).map(item=>item.label+' — '+item.reason).join('; ')}`});
        else {recordRunStep(id,state,details.reason || 'Refresh customer facts; fill and independently verify the current application page.');updateRun(id,{status:'filling',error:'Filling and independently verifying the current application page.'});}
      }
    });
  } catch(error){if(getRunById(id)?.status!=='stopped'){recordRunStep(id,'needs_attention',error.message);updateRun(id,{status:'needs_input',error:error.message});}}
  finally{if(process.connected)process.disconnect();}
});
