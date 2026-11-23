import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
process.env.DICE_PROJECT_ROOT=fs.mkdtempSync(path.join(os.tmpdir(),'application-performance-'));process.env.DICE_DB_PATH=path.join(process.env.DICE_PROJECT_ROOT,'test.db');
const {withApplicationTrace,timed,timingSummary,performanceFlags}=await import('../src/services/applicationPerformance.js');
const {chooseApplicationDecision,makeDecisionCandidate}=await import('../src/services/applicationDecisionService.js');
const {validateBatchChoices}=await import('../src/services/applicationBatchResolver.js');
const {resolutionCacheKey,cachedContextChoice}=await import('../src/services/applicationResolutionCache.js');
const {prepareApplication}=await import('../src/services/applicationController.js');
const {modelSchedulerLimits}=await import('../src/services/modelRequestGate.js');
const candidate=makeDecisionCandidate('fill_field','City',{answer:'Austin'});
test('deterministic fast path avoids model calls but still re-observes before proposing execution',async()=>{
 let reads=0,calls=0;const choice=await chooseApplicationDecision({run:{id:910,job_url:'https://fixture.test/job',email:'ada@test'},phase:'field',candidates:[candidate],fastPath:true,revision:()=> 'same',brief:()=>({}),execute:async()=>{reads++;return {pageKey:'same',controls:[]};},chat:async()=>{calls++;throw new Error('Model should not run');}});assert.equal(calls,0);assert.equal(reads,2);assert.equal(choice.source,'adapter');
 await assert.rejects(chooseApplicationDecision({run:{id:911,job_url:'https://fixture.test/job',email:'ada@test'},phase:'field',candidates:[candidate],fastPath:true,revision:()=> 'same',brief:()=>({}),execute:async()=>({pageKey:String(++reads)})}),error=>error.code==='AGENT_STALE');
});
test('batch protocol cannot borrow a candidate from another field or accept partial JSON',()=>{
 const other=makeDecisionCandidate('select_option','Mobile');const groups=[{candidates:[candidate]},{candidates:[other]}];assert.equal(validateBatchChoices(JSON.stringify({field_0:candidate.id,field_1:other.id}),groups).length,2);assert.throws(()=>validateBatchChoices(JSON.stringify({field_0:other.id,field_1:other.id}),groups));assert.throws(()=>validateBatchChoices(JSON.stringify({field_0:candidate.id}),groups));
});
test('cache invalidates for customer, options, record binding, profile changes and job scope',async()=>{
 const args={run:{email:'a@test',job_url:'https://fixture.test/job/1'},field:{id:'city',label:'City',options:['Austin']},context:{profile:{city:'Austin'}},intended:'Austin',kind:'option'};
 const key=resolutionCacheKey(args);for(const altered of [{...args,run:{...args.run,email:'b@test'}},{...args,field:{...args.field,options:['Boston']}},{...args,field:{...args.field,recordBinding:'second-record'}},{...args,context:{profile:{city:'Boston'}}},{...args,run:{...args.run,job_url:'https://fixture.test/job/2'}}])assert.notEqual(resolutionCacheKey(altered),key);
 let calls=0;for(let i=0;i<2;i++)assert.equal(await cachedContextChoice(args,async()=>{calls++;return 'Austin';}),'Austin');assert.equal(calls,1);
});
test('one authoritative transition is reused without a second polling loop',async()=>{
 let page=0,reads=0,checkpoints=0;const result=await prepareApplication({observe:async()=>{reads++;return page?{signature:'review',review:true,errors:false}:{signature:'first',controls:1,errors:false};},fill:async()=>({verified:true,unresolved:[]}),advance:async()=>{page=1;return {verifiedTransition:true,beforeSignature:'first',after:{signature:'review',review:true,errors:false}};},checkpoint:async()=>checkpoints++,report:async()=>{},isStopped:()=>false,wait:async()=>{throw new Error('No duplicate transition polling expected');}});assert.equal(result.review,true);assert.equal(checkpoints,1);assert.equal(reads,3);
});
test('nested timing spans report union coverage rather than summing overlapping work',async()=>{
 await withApplicationTrace(920,()=>timed('parent',()=>timed('child',async()=>{})));const summary=timingSummary(920);assert.equal(summary.spans,2);assert.equal(summary.pending.length,0);assert.ok(summary.instrumentedMs<=summary.operations.reduce((sum,row)=>sum+row.totalMs,0));assert.equal(JSON.stringify(summary).includes('password'),false);
});
test('scheduler remains conservative by default and rejects invalid limits',()=>{
 assert.equal(modelSchedulerLimits({}).concurrency,1);assert.equal(modelSchedulerLimits({APPLICATION_MODEL_CONCURRENCY:'2'}).concurrency,2);assert.throws(()=>modelSchedulerLimits({APPLICATION_MODEL_CONCURRENCY:'0'}));assert.equal(performanceFlags().fastPath,true);
});

test('provider scheduler supports bounded opt-in overlap and defaults remain unchanged afterward',async()=>{
 const {withModelRequestGate}=await import('../src/services/modelRequestGate.js');const previous=process.env.APPLICATION_MODEL_CONCURRENCY;process.env.APPLICATION_MODEL_CONCURRENCY='2';let active=0,maximum=0;
 try{await Promise.all([1,2].map(()=>withModelRequestGate('overlap-fixture',async()=>{active++;maximum=Math.max(maximum,active);await new Promise(resolve=>setTimeout(resolve,2200));active--;return {usage:{total_tokens:20}};})));assert.equal(maximum,2);}finally{if(previous===undefined)delete process.env.APPLICATION_MODEL_CONCURRENCY;else process.env.APPLICATION_MODEL_CONCURRENCY=previous;}
});
test('Stop removes queued model work before any provider call',async()=>{
 const {getDb}=await import('../src/db/database.js');const {withModelRequestGate}=await import('../src/services/modelRequestGate.js');getDb().prepare('INSERT INTO apply_runs(id,email,job_url,status) VALUES (?,?,?,?)').run(940,'fixture@test','https://fixture.test/job','stopped');let called=false;await assert.rejects(withApplicationTrace(940,()=>withModelRequestGate('stopped-fixture',async()=>{called=true;})),/Task stopped/);assert.equal(called,false);
});

test('browser ownership rechecks facts immediately before starting a queued command',async()=>{
 const {executeBrowserCommand}=await import('../src/services/browserOwnership.js');let checked=false;await assert.rejects(executeBrowserCommand('guard-only-fixture','async page=>true',{beforeExecute:()=>{checked=true;throw Object.assign(new Error('Facts changed'),{code:'AGENT_TASK_CHANGED'});}}),error=>error.code==='AGENT_TASK_CHANGED');assert.equal(checked,true);
});
