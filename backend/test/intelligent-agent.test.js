import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireBrowser } from '../src/services/browserOwnership.js';
import { transitionVerified, verifyApplicationPage } from '../src/services/applicationPageVerifier.js';
import { parseChoiceDecision } from '../src/services/applicationChoiceRecovery.js';
import { answerScope } from '../src/services/scopedApplicationAnswers.js';

test('checkpoint requires a changed page without validation errors',()=>{
  assert.equal(transitionVerified({signature:'one'},{signature:'one',errors:0}),false);
  assert.equal(transitionVerified({signature:'one'},{signature:'two',errors:1}),false);
  assert.equal(transitionVerified({signature:'one'},{signature:'two',errors:0}),true);
});
test('model recovery cannot propose arbitrary code, indexes or clicks',()=>{
  assert.deepEqual(parseChoiceDecision('{"action":"select","index":2}',2),{action:'pause'});
  assert.deepEqual(parseChoiceDecision('{"action":"submit"}',2),{action:'pause'});
  assert.deepEqual(parseChoiceDecision('{"action":"select","index":1}',2),{action:'select',index:1});
});
test('employer history is scoped separately from ordinary customer facts',()=>{
  const run={job_url:'https://cvshealth.wd1.myworkdayjobs.com/en-US/job/one'};
  assert.match(answerScope(run,'Have you ever been employed by CVS or its affiliates?'),/^employer:/);
  assert.equal(answerScope(run,'City'),'customer');
  assert.match(answerScope(run,'Why this role?'),/^job:/);
});
test('stale dead browser owner is reclaimed and release removes ownership',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'browser-owner-'));
  const release=acquireBrowser('test-session',{directory});
  assert.equal(fs.readdirSync(directory).length,1);
  release();assert.equal(fs.readdirSync(directory).length,0);
  fs.rmSync(directory,{recursive:true});
});
test('independent verifier rejects typed search text and accepts a real token',async()=>{
  let fields=[{id:'school',label:'School',custom:true,type:'text',value:'Example University',tokens:[],files:[]}];
  const page={locator:()=>({evaluateAll:async()=>fields})};
  const intended=[{id:'school',label:'School',type:'custom-select',value:'Example University'}];
  assert.equal((await verifyApplicationPage(page,intended)).ok,false);
  fields[0].tokens=['Example University'];
  assert.equal((await verifyApplicationPage(page,intended)).ok,true);
});
test('No, False and unanswered are distinct',async()=>{
  const field={id:'sms',label:'SMS',custom:false,type:'checkbox',value:'on',checked:false,tokens:[],files:[]};
  const page={locator:()=>({evaluateAll:async()=>[field]})};
  assert.equal((await verifyApplicationPage(page,[{id:'sms',label:'SMS',type:'checkbox',value:'False'}])).ok,true);
  assert.equal((await verifyApplicationPage(page,[{id:'sms',label:'SMS',type:'checkbox',value:''}])).ok,false);
});

test('a second action cannot take ownership while the first owns the browser',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'browser-exclusive-'));
  const release=acquireBrowser('exclusive',{directory});
  assert.throws(()=>acquireBrowser('exclusive',{directory}),error=>error.code==='BROWSER_BUSY');
  release();const again=acquireBrowser('exclusive',{directory});again();
  fs.rmSync(directory,{recursive:true});
});

const {prepareApplication}=await import('../src/services/applicationController.js');
test('controller fills all pages, checkpoints only observed transitions, and stops at review',async()=>{
  let page=0,filled=0,advanced=0;const checkpoints=[];
  const result=await prepareApplication({observe:async()=>({signature:String(page),controls:2,errors:0,review:page===3}),fill:async()=>{filled++;return {verified:true,unresolved:[]};},advance:async()=>{advanced++;page++;},checkpoint:async state=>checkpoints.push(state.signature),report:async()=>{},isStopped:()=>false,wait:async()=>{}});
  assert.equal(result.review,true);assert.equal(filled,3);assert.equal(advanced,3);assert.deepEqual(checkpoints,['1','2','3']);
});
test('failed Next never checkpoints or clicks again blindly',async()=>{
  let advances=0,checkpoints=0;
  await assert.rejects(prepareApplication({observe:async()=>({signature:'same',controls:1,errors:0}),fill:async()=>({verified:true}),advance:async()=>advances++,checkpoint:async()=>checkpoints++,report:async()=>{},isStopped:()=>false,wait:async()=>{}}),/did not produce a verified/);
  assert.equal(advances,1);assert.equal(checkpoints,0);
});
test('stop after a prepared fill prevents Next',async()=>{
  let stopped=false,advances=0;
  await assert.rejects(prepareApplication({observe:async()=>({signature:'one',controls:1}),fill:async()=>{stopped=true;return {verified:true};},advance:async()=>advances++,report:async()=>{},isStopped:()=>stopped}),/Task stopped/);
  assert.equal(advances,0);
});
test('newly revealed fields are rescanned before advancing',async()=>{
  let page=0,fills=0;
  await prepareApplication({observe:async()=>({signature:String(page),controls:1,review:page===1}),fill:async()=>({verified:++fills===2,rescan:fills===1}),advance:async()=>page++,checkpoint:async()=>{},report:async()=>{},isStopped:()=>false,wait:async()=>{}});
  assert.equal(fills,2);
});

test('model comparison reports measured results and does not invent missing costs',async()=>{
  const {evaluateApplicationModel}=await import('../src/services/applicationModelEvaluation.js');
  const result=await evaluateApplicationModel({model:'baseline',cases:[{id:'country',options:['UK','USA'],expected:{action:'select',index:1}},{id:'absent',options:['UK'],expected:{action:'pause'}}],decide:async({example})=>({message:{content:JSON.stringify(example.expected)}})});
  assert.equal(result.correct,2);assert.equal(result.costKnown,false);
});

const {applicationActivity}=await import('../src/services/applicationActivity.js');
const {applicationProfileKey}=await import('../src/services/applicationQuestionMapping.js');
test('portal clearly distinguishes active work, missing answers, recovery, security and final review',()=>{
  assert.equal(applicationActivity({status:'filling'},{workerActive:true}).requiresInput,false);
  assert.match(applicationActivity({status:'filling'},{workerActive:true}).title,/Working automatically/);
  assert.match(applicationActivity({status:'needs_input'},{hasQuestions:true}).title,/Waiting for your answers/);
  assert.equal(applicationActivity({status:'needs_input'}).requiresInput,true);
  assert.equal(applicationActivity({status:'awaiting_auth'},{authenticationNeedsInput:true}).requiresInput,true);
  assert.equal(applicationActivity({status:'waiting'}).mode,'review');
});
test('specific citizenship and unrestricted authorization declarations do not borrow generic eligibility',()=>{
  assert.equal(applicationProfileKey('Are you legally authorized to work in the U.S. for any employer without restrictions?'),'unrestricted_work_authorization');
  assert.equal(applicationProfileKey('Please list your country(ies) of citizenship and/or nationality'),'citizenship_countries');
  assert.equal(applicationProfileKey('Will you now or in the future require sponsorship for employment visa status?'),'needs_sponsorship');
  assert.equal(applicationProfileKey('Are you a U.S. citizen or national, lawful permanent resident, refugee, or political asylee?'),'us_person_status');
});

test('profile revision ignores derived metadata and key order, but detects changed facts',async()=>{
  const {applicationProfileRevision}=await import('../src/services/applicationProfileRevision.js');
  const first={email:'a@example.com',phone:'123',passport:{ready:true},documents:[{updated_at:'old'}]};
  const reordered={documents:[],passport:{ready:false},phone:'123',email:'a@example.com'};
  assert.equal(applicationProfileRevision(first),applicationProfileRevision(reordered));
  assert.notEqual(applicationProfileRevision(first),applicationProfileRevision({...first,phone:'456'}));
  assert.notEqual(applicationProfileRevision(first,{Sponsorship:'Yes'}),applicationProfileRevision(first,{Sponsorship:'No'}));
});

test('qualified ethnicity wording requires explicit saved race, Hispanic response and country',async()=>{
 const {matchDisclosureOption}=await import('../src/services/disclosureOptionMatch.js');
 const options=['Asian (Not Hispanic or Latino) (United States of America)','Black or African American (Not Hispanic or Latino) (United States of America)'];
 assert.equal(matchDisclosureOption('Ethnicity','Asian',options,{hispanic:'No',country:'United States'}),options[0]);
 assert.equal(matchDisclosureOption('Ethnicity','Asian',options,{country:'United States'}),null);
 assert.equal(matchDisclosureOption('Ethnicity','Asian',options,{hispanic:'Yes',country:'United States'}),null);
 assert.equal(matchDisclosureOption('Ethnicity','Asian',[...options,options[0]],{hispanic:'No',country:'United States'}),null);
});
