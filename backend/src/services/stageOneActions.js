import { isWorkdayJob } from './atsRouting.js';
import { runCli } from './playbookFill.js';
import {checkAgentBudget,recordAgentDecision} from './applicationDecisionStore.js';
import {storeContextChoice} from './applicationResolutionCache.js';
import {resolveApplicationBatch} from './applicationBatchResolver.js';
import {fillApplicationTextBatch,independentTextFields} from './applicationTextBatch.js';
import {decisionRevision} from './applicationDecisionBriefing.js';
import {withApplicationTrace,timed,performanceFlags} from './applicationPerformance.js';
import {splitApplicationIssues,saveReviewNotes} from './applicationReviewNotes.js';
import {resolveContextualAnswer} from './contextualAnswerResolver.js';
import {chooseApplicationDecision} from './applicationDecisionService.js';
import {finishAgentDecision} from './applicationDecisionStore.js';
import {customerApplicationContext} from './customerApplicationContext.js';
import {matchEducationOption} from './educationOptionMatch.js';
import {isReferralSource,selectReferralSource} from './referralSourceSelection.js';
import {retrieveCustomerAnswer} from './customerAnswerRetrieval.js';
import {makeDecisionCandidate,performApplicationDecision} from './applicationDecisionService.js';
import {workflowAnswerReceipt,updateWorkflowAnswerReceipt} from './workflowAnswerReceipts.js';
import {closeApplicationMenus} from './applicationMenus.js';
import {matchDisclosureOption} from './disclosureOptionMatch.js';
import {applicationResume,attachApplicationResume} from './applicationResume.js';
import {selectApplicationDate} from './applicationCalendar.js';
import {setPageIssues} from './applicationPageIssues.js';
import { applicationProfileRevision } from './applicationProfileRevision.js';
import { readQuestionOptions } from './applicationQuestionOptions.js';
import { recoverApplicationChoices } from './applicationChoiceRecovery.js';
import { scopedAnswer, answerScope, legacyEmployerAnswerAllowed } from './scopedApplicationAnswers.js';
import { verifyApplicationPage } from './applicationPageVerifier.js';
import { executeBrowserCommand, acquireBrowser } from './browserOwnership.js';
import { draftApplicationAnswers } from './applicationDraftAnswers.js';
import { requireCompleteProfile } from './strictProfileReadiness.js';
import { setPendingQuestions, pendingQuestions } from './workflowQuestions.js';
import { inspectCustomerFields, fillCustomerFields } from './currentPageFill.js';
import { listCustomers } from './profileService.js';
import { answersFor, questionKey } from '../models/applicationAnswerModel.js';
import { answerFor } from './formQuestions.js';
import { applicationProfileKey as fieldForLabel } from './applicationQuestionMapping.js';
import { WORKFLOW_NAVIGATION } from './workflowNavigation.js';
import { monitorStatus } from './stageOneMonitor.js';
import { getRunById, hasBusyRunForEmail, hasOtherOpenRunInSession, updateRun } from '../models/applyRunModel.js';
import { getDb } from '../db/database.js';
import { stageWorkers, startStageOne } from './stageOneService.js';
export const APPROVED_ACTIONS = ['google', 'google_continue', 'email', 'gmail', 'recheck', 'open_application', 'autofill_resume', 'apply_manually', 'use_last_application', 'apply_linkedin', 'fill_profile', ...Object.keys(WORKFLOW_NAVIGATION)];
async function executeApprovedAction(user, id, action, capturedAt, automatic=false, expectedPageKey, agentPlanned=false) {
  if (user?.role !== 'admin') throw Object.assign(new Error('Admin access required'), { status: 403 });
  if (['autofill_resume','use_last_application','apply_linkedin'].includes(action)) throw new Error('Apply Manually is required. Previous-application and resume-autofill entry routes are disabled.');
  if (!APPROVED_ACTIONS.includes(action)) throw Object.assign(new Error('Unknown action'), { status: 400 });
  const run = getRunById(Number(id));
  if (['save_continue','next_page'].includes(action) && pendingQuestions(id).length) throw new Error('Answer and save the pending customer questions before continuing.');
  if (!run?.batch_session || !isWorkdayJob(run.job_url) || ['stopped', 'waiting'].includes(run.status)) throw Object.assign(new Error('This sign-in task is not awaiting an action.'), { status: 400 });
  const customer = listCustomers().find(person=>person.email===run.email);
  if (!customer) throw new Error('Customer not found');
  requireCompleteProfile(customer);
  const capture = monitorStatus(run.id);
  const age = Date.now() - new Date((capture?.captured_at || '').replace(' ', 'T') + 'Z').getTime();
  if (!capture?.capture_ok || !capture.actions.includes(action) || !Number.isFinite(age) || age > 30000 || (capturedAt && capturedAt !== capture.captured_at)) throw Object.assign(new Error('The screenshot changed or is not fresh. Review the latest screenshot and choose an available action again.'), { status: 409 });
  const worker = stageWorkers.get(run.id);
  if (worker) throw Object.assign(new Error('The automatic browser controller is working. Stop the task before overriding it.'), { status: 409 });
  if(!agentPlanned && ['open_application','apply_manually','email','google'].includes(action)) {
    const execute=async code=>{if(getRunById(run.id)?.status==='stopped')throw new Error('Task stopped');const response=await timed('browser.command',()=>executeBrowserCommand(run.batch_session,code));return JSON.parse(response.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1] || 'null');};
    const choices=(automatic?['open_application','apply_manually','email','google'].filter(id=>capture.actions.includes(id)):[action]).map(id=>makeDecisionCandidate(id,id.replaceAll('_',' '),{source:automatic?'Unique currently offered employer route':'Explicit user-approved recovery route',expected:'The selected route opens on the correct employer or Google account page'}));
    const outcome=await performApplicationDecision({run,phase:'entry',execute,candidates:choices},
      (candidate,guardedExecute,decision)=>executeApprovedAction(user,id,candidate.action,monitorStatus(run.id).captured_at,automatic,decision.pageKey,true),
      async(result,candidate)=>{for(let attempt=0;attempt<12;attempt++) {
        const evidence=await execute(`async page=>({passwords:await page.locator('input[type="password"]:visible').count(),manual:await page.getByRole('button',{name:/^apply manually$/i}).or(page.getByRole('link',{name:/^apply manually$/i})).filter({visible:true}).count(),application:new URL(page.url()).pathname.includes('/apply/'),google:page.context().pages().some(tab=>!tab.isClosed()&&new URL(tab.url()).hostname==='accounts.google.com')})`);
        const ok=candidate.action==='google'?evidence.google:candidate.action==='email'?evidence.passwords>0:candidate.action==='apply_manually'?evidence.application || evidence.passwords>0:evidence.manual>0 || evidence.application || evidence.passwords>0;
        if(ok)return {ok:true,reason:'Expected application/account entry state independently observed'};
        await new Promise(resolve=>setTimeout(resolve,250));
      }return {ok:false,reason:'The clicked route did not produce the expected account/application state'};});
    return outcome.result;
  }
  getDb().exec('CREATE TABLE IF NOT EXISTS stage_one_approved_actions(id INTEGER PRIMARY KEY,run_id INTEGER,action TEXT,approved_at TEXT DEFAULT CURRENT_TIMESTAMP)');
  getDb().prepare('INSERT INTO stage_one_approved_actions(run_id,action) VALUES (?,?)').run(run.id, action);
  if (!automatic && (['save_continue', 'next_page', 'fill_profile'].includes(action)
    || (action === 'recheck' && capture.step === 'application'))) {
    updateRun(run.id, { status: 'continuing', error: 'Automatic filling will resume when this profile is available.' });
    return { ok: true, resuming: true };
  }
  if (action === 'fill_profile') {
    const person = listCustomers().find((customer) => customer.email === run.email);
    if (!person) throw new Error('Customer not found');
    let expectedProfileRevision;
    const assertResolvedFacts=()=>{if(expectedProfileRevision && applicationProfileRevision(listCustomers().find(customer=>customer.email===run.email),answersFor(person.id))!==expectedProfileRevision)throw Object.assign(new Error('Confirmed customer facts changed; refresh the page plan.'),{code:'AGENT_TASK_CHANGED'});};
    const execute = async (code) => {
      if(getRunById(run.id)?.status==='stopped') throw new Error('Task stopped');
      const response = await timed('browser.command',()=>executeBrowserCommand(run.batch_session,code,{beforeExecute:assertResolvedFacts}));
      const section = response.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1];
      return JSON.parse(section || 'null');
    };
    const pageKey=await execute(`async page=>JSON.stringify([new URL(page.url()).pathname,await page.getByRole('heading').allTextContents(),await page.locator('[aria-current="step"],[data-automation-id="progressBarActiveStep"]').allTextContents()])`);
    const resumeSection=await execute(`async page=>(await page.locator('body').innerText()).toLowerCase().includes('resume/cv') && !(await page.getByRole('button',{name:/^submit(?: application)?$/i}).filter({visible:true}).count())`);
    let resumeIssue;
    if(resumeSection) {
      const selected=applicationResume(run,person);
      const plannedUpload=await performApplicationDecision({run,phase:'resume',execute,candidates:[makeDecisionCandidate('upload_resume','Attach '+selected.name,{target:'Resume/CV',answer:selected.name,source:selected.optimized?'Optimized resume for this customer and job':'Selected customer resume',expected:'Website acknowledges this exact filename'})]},
        (candidate,guardedExecute)=>guardedExecute(`async page=>{
          if(new URL(page.url()).origin!==${JSON.stringify(new URL(run.job_url).origin)})throw new Error('Wrong employer page');
          return (${attachApplicationResume.toString()})(page,${JSON.stringify(selected)});
        }`), result=>({ok:result?.verified===true,reason:result?.verified?'Website acknowledged the selected filename':'Resume upload was not acknowledged'}));
      const uploaded=plannedUpload.result;
      if(!uploaded?.verified)resumeIssue={label:'Resume/CV',reason:'The website has not confirmed the selected resume attachment',kind:'upload'};
      else getDb().prepare('UPDATE application_resume_selection SET verified=1 WHERE run_id=?').run(run.id);
    }
    const fields = await execute(`async page => {
      if (new URL(page.url()).origin !== ${JSON.stringify(new URL(run.job_url).origin)}) throw new Error('Wrong employer page');
      return (${inspectCustomerFields.toString()})(page);
    }`);
    if (!Array.isArray(fields)) throw new Error('Could not read the current form');
    const customerContext=customerApplicationContext(run);
    const saved = customerContext.savedAnswers;
    const revision=applicationProfileRevision(person,saved);expectedProfileRevision=revision;
    const answers = [], missing = [], resolutionRequests=[];
    const discoveredOptions=new Map();
    const discoverOptions=async field=>{if(discoveredOptions.has(field.id))return [...discoveredOptions.get(field.id)];const choices=await timed('options.discovery',()=>execute(`async page=>(${readQuestionOptions.toString()})(page,${JSON.stringify(field)})`)).catch(()=>[]);discoveredOptions.set(field.id,choices);return [...choices];};
    for (const field of fields) {
      // Repeated fields require record-level binding; a flat name must never fill two jobs.
      if (fields.filter(other=>other.label===field.label).length > 1) {
        missing.push({label:field.label,reason:'Repeated records require an unambiguous job/school association',controlFailure:true});
        continue;
      }
      if(field.type==='file')continue; // Resume upload is mandatory and verified separately above.
      if(isReferralSource(field.label)){
        if(!field.id){missing.push({label:field.label,reason:'Referral-source selector has no stable control ID',controlFailure:true});continue;}
        const plan=await performApplicationDecision({run,phase:'field',execute,candidates:[makeDecisionCandidate('fill_field',field.label,{target:field.id,source:'User-authorized general referral-source fallback',expected:'One real leaf option is selected and independently verified'})]},
          (candidate,guarded)=>guarded(`async page=>(${selectReferralSource.toString()})(page,${JSON.stringify(field)})`),
          async value=>{if(!value)return {ok:false,reason:'No actual referral-source leaf was selected'};const checked=await execute(`async page=>(${verifyApplicationPage.toString()})(page,${JSON.stringify([{...field,value}])})`);return {ok:checked.verified.includes(field.label),reason:'Selected referral-source leaf independently checked'};});
        if(plan.checked.ok)answers.push({...field,value:plan.result,source:'User-authorized referral-source fallback'});
        else missing.push({label:field.label,reason:'Random referral-source selection needs control recovery; saved answers and LinkedIn search are disabled for this question',controlFailure:true});
        continue;
      }
      const key = fieldForLabel(field.label);
      const contactKeys = { 'phone number':'phone', 'phone':'phone', 'city':'city', 'address line 1':'address_line_1', 'address line 2':'address_line_2', 'postal code':'postal_code', 'zip code':'postal_code' };
      const contactValue = person[contactKeys[field.label.toLowerCase()]];
      const scoped = scopedAnswer(person.id,run,field.label);
      const general = answerScope(run,field.label)==='customer' ? saved : legacyEmployerAnswerAllowed(run,field.label) ? {[field.label]:saved[field.label]} : {};
      const receipt=workflowAnswerReceipt(run.id,field.label);
      const retrieved=retrieveCustomerAnswer({profile:customerContext.profile,saved,run,label:field.label});
      let resolvedFactSource;
      let value = receipt?.value ?? scoped ?? (contactValue != null && String(contactValue).trim() ? contactValue : undefined) ?? retrieved?.value ?? general[field.label] ?? general[questionKey(field.label)] ?? (key ? person[key] : undefined);
      if ((value == null || value === '') && key) value = general[key] || general[Object.keys(general).find((label) => fieldForLabel(label) === key)] || value;
      if(key==='phone_extension' && (value==null || value==='') && (field.existingValue===person.phone || /^\+\d+$/.test(field.existingValue || ''))){answers.push({...field,value:'',source:'Repair incorrect automatic phone-number mapping; no extension is saved'});continue;}
      if(field.type==='calendar-date' && field.today){const now=new Date();value=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;}
      if(field.type==='exclusive-choice' && value!=null){const normalized=String(value).trim().toLowerCase();const prefix=/^(no|false)$/.test(normalized)?/^no,/i:/^(yes|true)$/.test(normalized)?/^yes,/i:/decline|prefer not|do not want/.test(normalized)?/do not want|prefer not|decline/i:null;const matches=prefix?field.options.filter(option=>prefix.test(option)):[];if(matches.length===1)value=matches[0];}
      if (field.type === 'checkbox' && /^i have a preferred name$/i.test(field.label)) value = Boolean(person.preferred_name);
      if (value == null || value === '') {
        // Restrict heuristic mappings to basic contact fields; never invent demographics or history.
        if (/^(first name|last name|email|email address|phone|phone number|city|location|linkedin.*)$/i.test(field.label)) value = answerFor(field.label, person);
      }
      if(value==null || value===''){
        const first=await resolveContextualAnswer({field:{...field,options:[]},context:customerContext,run,chooseFact:async()=>{
          if(['off','shadow'].includes(process.env.APPLICATION_AGENT_MODE))return null;
          const facts=[...Object.entries(customerContext.profile).filter(([key,item])=>!['id','email'].includes(key)&&item!=null&&String(item).trim()&&typeof item!=='object').map(([key,item])=>({value:item,source:'Customer profile: '+key})),...Object.entries(saved).filter(([label,item])=>answerScope(run,label)==='customer'&&item!=null&&String(item).trim()).map(([label,item])=>({value:item,source:'Saved customer answer: '+label}))];
          const candidates=facts.map(fact=>makeDecisionCandidate('fill_field',fact.source,{target:field.id||field.label,answer:fact.value,source:fact.source,expected:'Use this confirmed fact ONLY if it answers '+field.label+' with identical meaning; otherwise request help'}));
          candidates.push(makeDecisionCandidate('request_help','No matching confirmed fact',{source:'Missing customer information',expected:'Do not infer a fact from an unrelated profile field'}));
          if(performanceFlags().batchResolution){resolutionRequests.push({kind:'fact',field,candidates,receiptValue:receipt?.value});return null;}
          const choice=await chooseApplicationDecision({run,phase:'fact_resolution',execute,candidates});finishAgentDecision(choice.id,'observed','Fact association proposed; website verification remains required.');
          return choice.candidate.action==='fill_field'?{value:choice.candidate.answer,source:choice.candidate.source}:null;
        }});
        if(first.status==='resolved'){value=first.value;resolvedFactSource=first.source;}
      }
      if((value==null || value==='') && (field.currentChecked || /^language$/i.test(field.label) && field.existingValue && !/select one/i.test(field.existingValue)))continue;
      if ((value == null || value === '') && field.required === false) continue;
      if (value == null || value === '') { missing.push({label:field.label,reason:'No confirmed customer answer saved'}); continue; }
      if(field.type==='custom-select' && !field.options?.length){
        const liveSelection=!field.invalid&&!field.expanded?(field.selectedValues?.length?field.selectedValues:field.isButton&&field.existingValue?[field.existingValue]:[]):[];
        const preserved=liveSelection.length?await resolveContextualAnswer({field:{...field,options:liveSelection},context:customerContext,run,value}):null;
        if(preserved?.status==='resolved'){field.options=liveSelection;value=preserved.value;}
        else field.options=await discoverOptions(field);
      }
      const resolution=await resolveContextualAnswer({field,context:customerContext,run,value,source:receipt?'Human answer saved in this run':scoped?'Confirmed scoped answer':retrieved?.source||resolvedFactSource,chooseEquivalent:async request=>{
        if(['off','shadow'].includes(process.env.APPLICATION_AGENT_MODE))return null;
        const candidates=[...request.field.options.map(option=>makeDecisionCandidate('select_option',option,{target:field.id||field.label,answer:option,source:request.source+'; confirmed original answer: '+String(request.intended),expected:'Choose ONLY a semantically equivalent option for this exact question; otherwise request help'})),makeDecisionCandidate('request_help','No equivalent option',{source:'Do not invent or change the customer fact',expected:'Pause only this unresolved selection'})];
        if(performanceFlags().batchResolution){resolutionRequests.push({kind:'option',field:{...field,options:request.field.options},intended:request.intended,candidates,receiptValue:receipt?.value});return null;}
        const decision=await chooseApplicationDecision({run,phase:'answer_resolution',execute,candidates});
        finishAgentDecision(decision.id,'observed','Answer mapping proposed only; browser execution and independent verification still required.');
        return decision.candidate.action==='select_option'?decision.candidate.answer:null;
      }});
      if(resolution.status==='resolved')value=resolution.value;
      else if(resolution.status==='unresolved'){missing.push({label:field.label,reason:resolution.reason,controlFailure:true,savedValue:String(value),options:field.options});continue;}
      answers.push({...field,source:(resolution.source || 'Confirmed customer context')+'; '+resolution.strategy,receiptValue:receipt?.value,value:typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)});
    }
    if(resolutionRequests.length){
      const proposals=await resolveApplicationBatch({run,groups:resolutionRequests,execute});
      for(const {group,candidate} of proposals){
        if(candidate.action==='request_help')continue;
        let field=group.field,value=candidate.answer;
        storeContextChoice({run,field:group.kind==='fact'?{...field,options:[]}:field,context:customerContext,intended:group.intended,kind:group.kind},group.kind==='fact'?{value,source:candidate.source}:value);
        if(group.kind==='fact'){
          if(field.type==='custom-select'&&!field.options?.length)field={...field,options:await discoverOptions(field)};
          const mapping=await resolveContextualAnswer({field,context:customerContext,run,value,source:candidate.source});
          if(mapping.status!=='resolved')continue;value=mapping.value;
        }
        const existing=answers.findIndex(answer=>answer.label===field.label);if(existing>=0)answers.splice(existing,1);
        answers.push({...field,value:String(value),receiptValue:group.receiptValue,source:candidate.source+'; batch contextual mapping'});
        for(let index=missing.length-1;index>=0;index--)if(missing[index].label===field.label)missing.splice(index,1);
      }
    }
    try {
      const proposed=await draftApplicationAnswers(run.id,person,missing.filter(item=>!item.controlFailure).map(item=>fields.find(field=>field.label===item.label)).filter(Boolean),saved);
      for(let index=missing.length-1;index>=0;index--){const value=proposed[missing[index].label];if(value){answers.push({...fields.find(field=>field.label===missing[index].label),value,source:'AI draft grounded in the selected customer resume'});missing.splice(index,1);}}
    } catch { /* confirmed saved answers still fill when AI is unavailable */ }
    const result = {filled:[],unresolved:[],attempts:[]};
    const already=await execute(`async page=>(${verifyApplicationPage.toString()})(page,${JSON.stringify(answers)})`);
    const remaining=answers.filter(answer=>!already?.verified?.includes(answer.label));
    result.filled.push(...(already?.verified||[]));
    for(const answer of answers.filter(answer=>already?.verified?.includes(answer.label)))updateWorkflowAnswerReceipt(run.id,answer.label,true,'Accepted value independently confirmed',answer.receiptValue);
    if(performanceFlags().textBatch && performanceFlags().fastPath){
      while(true){const batch=independentTextFields(remaining);if(!batch.length)break;
        const factRevision=decisionRevision(run.id);const batchDecisions=[];
        try{for(const answer of batch){checkAgentBudget(run.id);const id=recordAgentDecision(run.id,{phase:'field',pageKey,revision:factRevision,candidate:makeDecisionCandidate('fill_field',answer.label,{target:answer.id,answer:answer.value}),card:{observation:'Independent confirmed text field',intended_result:'Fill confirmed value',reason:'Sequential page text batch',answer_source:answer.source,success_check:'Independent accepted-value verification',failure_alternative:'Retry only failed field with individual adapter'},source:'adapter',model:null});batchDecisions.push(id);finishAgentDecision(id,'executing','Part of a bounded sequential text batch');}}catch(error){for(const id of batchDecisions)finishAgentDecision(id,'cancelled','Batch not started: action budget exhausted');throw error;}
        const outcome=await timed('browser.text_batch',()=>execute(`async page=>(${fillApplicationTextBatch.toString()})(page,${JSON.stringify(batch)},${JSON.stringify({origin:new URL(run.job_url).origin,pageKey})})`));
        if(outcome?.rescan || decisionRevision(run.id)!==factRevision){for(const id of batchDecisions)finishAgentDecision(id,'stale','Page or confirmed facts changed; re-observe before proceeding.');return {verified:false,rescan:true,unresolved:[]};}
        const verified=await timed('verification.text_batch',()=>execute(`async page=>(${verifyApplicationPage.toString()})(page,${JSON.stringify(batch)})`));
        for(const [index,answer] of batch.entries()){const ok=verified.verified.includes(answer.label);finishAgentDecision(batchDecisions[index],ok?'verified':'failed',ok?'Batch accepted value independently verified':'Individual adapter fallback required');result.attempts.push({label:answer.label,strategy:'sequential-text-batch',result:ok?'verified':'individual-retry'});updateWorkflowAnswerReceipt(run.id,answer.label,ok,ok?'Batch independently verified':'Individual adapter fallback',answer.receiptValue);if(ok)result.filled.push(answer.label);else result.unresolved.push({label:answer.label,reason:'Text batch needs individual retry'});}
        // Failed items remain for the existing individual adapter, but are not batched again.
        for(const answer of batch){if(verified.verified.includes(answer.label))remaining.splice(remaining.indexOf(answer),1);else answer.batchAttempted=true;}
        if(batch.every(answer=>!verified.verified.includes(answer.label)))break;
      }
    }
    while(remaining.length){
      const candidates=(performanceFlags().fastPath?remaining.slice(0,1):remaining).map(answer=>makeDecisionCandidate(answer.type==='calendar-date'?'select_date':'fill_field',answer.label,{target:answer.id || answer.radioName || answer.label,answer:answer.value,source:answer.source,expected:'Accepted value matches the intended answer; no validation error',field:answer}));
      let planned;
      try {
        planned=await performApplicationDecision({run,phase:'field',execute,candidates},async(candidate,guardedExecute)=>{
          const answer=candidate.field;
          if(answer.type==='calendar-date') {
            const date=await guardedExecute(`async page=>(${selectApplicationDate.toString()})(page,${JSON.stringify(answer)},${JSON.stringify(answer.value)})`);
            return {filled:date?.verified?[answer.label]:[],unresolved:date?.verified?[]:[{label:answer.label,reason:'Calendar selection could not be verified'}],attempts:[{label:answer.label,strategy:'calendar',result:date?.verified?'verified':'failed'}]};
          }
          return guardedExecute(`async page=>{
            if(new URL(page.url()).origin!==${JSON.stringify(new URL(run.job_url).origin)})throw new Error('Wrong employer page');
            return (${fillCustomerFields.toString()})(page,${JSON.stringify([answer])});
          }`);
        },async(item,candidate)=>{
          await execute(`async page=>(${closeApplicationMenus.toString()})(page)`);
          const checked=await execute(`async page=>(${verifyApplicationPage.toString()})(page,${JSON.stringify([candidate.field])})`);
          return {ok:checked?.verified?.includes(candidate.label) && !checked.issues.some(issue=>issue.label===candidate.label),reason:checked?.verified?.includes(candidate.label)?'Accepted answer independently confirmed':checked?.issues.find(issue=>issue.label===candidate.label)?.reason || 'Accepted value could not be verified'};
        });
      } catch(error) {
        if(error.code==='AGENT_TASK_CHANGED')return {ok:true,filled:[],verified:false,rescan:true,unresolved:[{label:'Updated customer details',reason:error.message}]};
        throw error;
      }
      updateWorkflowAnswerReceipt(run.id,planned.decision.candidate.label,planned.checked.ok,planned.checked.reason,planned.decision.candidate.field.receiptValue);
      const item=planned.result;
      if(!item)throw new Error('Could not read the field result');
      result.attempts.push(...(item.attempts||[]));
      if(planned.checked.ok)result.filled.push(planned.decision.candidate.label);
      else result.unresolved.push(...(item.unresolved?.length?item.unresolved:[{label:planned.decision.candidate.label,reason:planned.checked.reason}]));
      remaining.splice(remaining.findIndex(answer=>answer===planned.decision.candidate.field),1);
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    if (!result) throw new Error('Could not verify the fill results');
    getDb().exec('CREATE TABLE IF NOT EXISTS application_field_attempts(run_id INTEGER PRIMARY KEY,attempts TEXT)');
    getDb().prepare('INSERT INTO application_field_attempts(run_id,attempts) VALUES (?,?) ON CONFLICT(run_id) DO UPDATE SET attempts=excluded.attempts').run(run.id,JSON.stringify(result.attempts || []));
    try { await recoverApplicationChoices({run,answers,unresolved:result.unresolved,execute}); } catch { /* independent verification below decides whether recovery succeeded */ }
    if(applicationProfileRevision(listCustomers().find(customer=>customer.email===run.email),answersFor(person.id))!==revision) return {ok:true,filled:[],verified:false,rescan:true,unresolved:[{label:'Updated customer details',reason:'Saved facts changed during filling; refreshing and re-verifying the page.'}]};
    await execute(`async page=>(${closeApplicationMenus.toString()})(page)`);
    const checked = await execute(`async page => {
      if (new URL(page.url()).origin !== ${JSON.stringify(new URL(run.job_url).origin)}) throw new Error('Wrong employer page');
      return (${verifyApplicationPage.toString()})(page, ${JSON.stringify(answers)});
    }`);
    if (getRunById(run.id)?.status === 'stopped') throw new Error('Task stopped');
    const latestFields=await execute(`async page => (${inspectCustomerFields.toString()})(page)`);
    const rescan=Array.isArray(latestFields) && latestFields.some(field=>!fields.some(old=>old.id ? old.id===field.id : old.label===field.label));
    const allUnresolved = [...(resumeIssue?[resumeIssue]:[]),...missing, ...result.unresolved.filter(item=>!checked?.verified?.includes(item.label)), ...(checked?.issues || [{label:'Page',reason:'Independent verification failed'}])].filter((item,index,all)=>all.findIndex(other=>other.label===item.label)===index);
    const {blocking:unresolved,deferred}=splitApplicationIssues(allUnresolved,fields);
    saveReviewNotes(run.id,deferred);
    const prompts=unresolved.filter(item=>fields.some(field=>field.label===item.label) && !item.controlFailure && !['calendar-date','file'].includes(fields.find(field=>field.label===item.label)?.type)).map(item=>({...item,kind:missing.some(question=>question.label===item.label)?'missing':'selection',savedValue:answers.find(answer=>answer.label===item.label)?.value}));
    for(const item of prompts) {
      const field=fields.find(field=>field.label===item.label);
      if(field?.type==='custom-select' && !field.options?.length) {
        try {field.options=await execute(`async page => {
          if(new URL(page.url()).origin!==${JSON.stringify(new URL(run.job_url).origin)}) throw new Error('Wrong employer page');
          return (${readQuestionOptions.toString()})(page,${JSON.stringify(field)});
        }`);} catch { /* show the exact question even when options cannot be read */ }
      }
    }
    for(const answer of answers){const issue=allUnresolved.find(issue=>issue.label===answer.label);updateWorkflowAnswerReceipt(run.id,answer.label,!issue,issue?.reason || '',answer.receiptValue);}
    const questions=prompts.map(item=>({...item,fieldId:fields.find(field=>field.label===item.label)?.id,options:fields.find(field=>field.label===item.label)?.options || []}));
    setPendingQuestions(run.id,questions);
    setPageIssues(run.id,pageKey,unresolved.map(item=>({...item,savedValue:answers.find(answer=>answer.label===item.label)?.value,options:questions.find(question=>question.label===item.label)?.options || []}))); 
    updateRun(run.id, { status: 'awaiting_auth', error: `Filled and checked ${result.filled.length} fields. ${unresolved.length ? 'Needs review: ' + unresolved.map((item) => item.label + ' (' + item.reason + ')').join('; ') : 'Continuing automatically after independent verification.'}`, leftover_fields: JSON.stringify(unresolved.map((item) => item.label)) });
    return { ok: true, filled: checked?.verified || [], unresolved, verified: unresolved.length===0, reviewNotes:deferred, rescan };
  }
  const entryPatterns = { open_application: '^apply$|^apply now$', autofill_resume: '^autofill with resume$', apply_manually: '^apply manually$', use_last_application: '^use my last application$', apply_linkedin: '^apply with linkedin$' };
  const navigation = WORKFLOW_NAVIGATION[action];
  if (['google', 'google_continue', 'email'].includes(action) || entryPatterns[action] || navigation) {
    const pattern = navigation?.pattern || entryPatterns[action] || (action === 'google_continue' ? '^continue$' : action === 'google' ? '^sign in with google$|^continue with google$' : '^sign in with email$|^continue with email$');
    const code = `async page => {
      if(${JSON.stringify(expectedPageKey || null)} && JSON.stringify([new URL(page.url()).pathname,await page.getByRole('heading').allTextContents(),await page.locator('[aria-current="step"],[data-automation-id="progressBarActiveStep"]').allTextContents()])!==${JSON.stringify(expectedPageKey || null)})throw new Error('Decision page changed; no navigation executed');
      if (${JSON.stringify(action)} === 'google_continue') {
        const tabs = page.context().pages().filter(tab => !tab.isClosed() && new URL(tab.url()).hostname === 'accounts.google.com');
        page = tabs.at(-1) || page;
        const body = (await page.locator('body').innerText()).toLowerCase();
        if (new URL(page.url()).hostname !== 'accounts.google.com' || !body.includes(${JSON.stringify(run.email.toLowerCase())}) || !body.includes('myworkday.com')) throw new Error('Google account or Workday consent identity changed. Review a fresh screenshot.');
      } else if (new URL(page.url()).origin !== ${JSON.stringify(new URL(run.job_url).origin)}) throw new Error('Return to the employer tab first');
      if (${JSON.stringify(action)}==='open_application' && new URL(page.url()).pathname.replace(/^\\/[a-z]{2}-[A-Z]{2}\\//,'/')!==new URL(${JSON.stringify(run.job_url)}).pathname.replace(/^\\/[a-z]{2}-[A-Z]{2}\\//,'/')) throw new Error('The selected job page changed');
      if (await page.locator('input[type="password"]:visible').count()) throw new Error('Password form already visible; choose Retry sign-in instead');
      const control = page.getByRole('button', { name: new RegExp(${JSON.stringify(pattern)}, 'i') }).or(page.getByRole('link', { name: new RegExp(${JSON.stringify(pattern)}, 'i') })).filter({ visible: true });
      if (await control.count() !== 1) throw new Error('The approved sign-in option is no longer uniquely available');
      await control.click({ timeout: 3000 });
      return { clicked: true };
    }`;
    const response = await executeBrowserCommand(run.batch_session,code,{timeout:15000});
    let result;
    try { result = JSON.parse(response.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1]); } catch { /* fail closed */ }
    if (!result?.clicked) throw new Error('Approved action could not be completed. Review the current Chrome page.');
    if (navigation) {
      updateRun(run.id, { status: 'awaiting_auth', error: 'Checking that the next application page opened successfully.' });
      return { ok: true };
    }
    if (entryPatterns[action]) {
      updateRun(run.id, { status: 'awaiting_auth', error: 'Application opened. Continuing automatically with saved customer details; stopping at final review.' });
      return { ok: true };
    }
    updateRun(run.id, { status: 'awaiting_auth', error: action === 'google_continue' ? 'Approved Google Continue clicked. Monitoring the return to the employer site; choose Recheck and continue when it returns.' : action === 'google' ? 'Opened Google sign-in. Choose the correct customer account and review any Google consent or security checks in Chrome.' : 'Opened email sign-in; continuing the employer workflow.' });
    if (action === 'google' || action === 'google_continue') return { ok: true };
  }
  updateRun(run.id, { status: 'error', error: 'Continuing the user-approved sign-in action.' });
  startStageOne(user, { id: run.id, verifyFirst: action === 'gmail' });
  return { ok: true };
}

const actionLocks = new Map();

export function hasStageActionForEmail(email) {
  return [...actionLocks.values()].includes(email);
}

export async function approveStageOneAction(user, id, action, capturedAt, automatic=false, expectedPageKey) {
  if (actionLocks.has(id)) throw Object.assign(new Error('An approved action is already in progress.'), { status: 409 });
  const run=getRunById(Number(id));
  const release=acquireBrowser(`action-${run?.email || id}`);
  actionLocks.set(id, run?.email);
  try {
    if (user?.role === 'admin' && run?.batch_session && isWorkdayJob(run.job_url) &&
        !automatic && !['stopped', 'waiting'].includes(run.status) && hasOtherOpenRunInSession(run)) {
      const resumes = ['save_continue', 'next_page', 'fill_profile'].includes(action)
        || (action === 'recheck' && monitorStatus(run.id)?.step === 'application');
      if (!resumes) {
        if (hasBusyRunForEmail(run.email, { resuming: true, exceptId: run.id })) {
          throw Object.assign(new Error('Another application is running for this profile. Try this action when it pauses or reaches review.'), { status: 409 });
        }
        if (run.tab_index == null) throw Object.assign(new Error('The application tab is not available.'), { status: 409 });
        const selected = runCli([`-s=${run.batch_session}`, 'tab-select', String(run.tab_index)]);
        if (selected.status !== 0 || /### Error/.test(selected.stdout)) throw Object.assign(new Error('Could not select the application tab.'), { status: 409 });
      }
    }
    return await withApplicationTrace(id, () => timed('application.' + action,
      () => executeApprovedAction(user, id, action, capturedAt, automatic, expectedPageKey)));
  }
  finally { actionLocks.delete(id); release(); }
}
