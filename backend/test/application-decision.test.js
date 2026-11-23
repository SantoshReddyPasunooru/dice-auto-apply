process.env.APPLICATION_FAST_PATH='false';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DICE_PROJECT_ROOT=fs.mkdtempSync(path.join(os.tmpdir(),'goal-decisions-'));
process.env.DICE_DB_PATH=path.join(process.env.DICE_PROJECT_ROOT,'test.db');
const {makeDecisionCandidate,validateDecision,chooseApplicationDecision,performApplicationDecision}=await import('../src/services/applicationDecisionService.js');
const {sanitizeDecisionData}=await import('../src/services/applicationDecisionBriefing.js');
const {agentLimits,checkAgentBudget,agentDecisionHistory,recordAgentDecision,beginAgentAnalysis}=await import('../src/services/applicationDecisionStore.js');
const {answerScope}=await import('../src/services/scopedApplicationAnswers.js');
const card=id=>({candidate_id:id,observation:'Visible supported field',intended_result:'Accepted saved answer',reason:'Use the confirmed fact to progress to review',answer_source:'Confirmed profile',success_check:'Accepted value independently read',failure_alternative:'Inspect another supported strategy'});
const snapshot={pageKey:'page-one',url:'https://fixture.test/job',image:'fixture-image',observedAt:1,controls:[{id:'first',accepted:''}]};
const candidate=makeDecisionCandidate('fill_field','First Name',{target:'first',answer:'Ada',source:'Confirmed profile'});
function options(id,extra={}){return {run:{id,job_url:'https://fixture.test/job',email:'ada@example.com'},phase:'field',candidates:[candidate],execute:async code=>({...snapshot,image:code.includes(',false,')?undefined:snapshot.image}),model:'fixture-vision',brief:()=>({goal:'Reach final review; never submit',allowedActions:[candidate]}),revision:()=> 'revision-one',chat:async()=>({message:{content:JSON.stringify(card(candidate.id))},usage:{cost:0.001,total_tokens:100}}),...extra};}
test('the model may select only offered candidate IDs and cannot change answers or return code',()=>{
 assert.equal(validateDecision(JSON.stringify(card(candidate.id)),[candidate]).candidate.answer,'Ada');
 assert.throws(()=>validateDecision(JSON.stringify({...card(candidate.id),value:'Different person'}),[candidate]),/unsupported/);
 assert.throws(()=>validateDecision(JSON.stringify(card('submit-anyway')),[candidate]),/allowed/);
 assert.throws(()=>makeDecisionCandidate('submit','Submit application'),/Unsupported/);
 assert.throws(()=>validateDecision('null',[candidate]),/JSON object/);
});
test('secret-labelled answers and nested credential keys are omitted from the briefing',()=>{
 const value=sanitizeDecisionData({password:'hidden',nested:{api_key:'hidden',email:'ada@example.com'},answers:[{label:'Employer password',value:'hidden'},{label:'City',value:'Austin'}]});
 assert.equal(JSON.stringify(value).includes('hidden'),false);assert.equal(value.answers.length,1);
});
test('fresh model choice carries the goal card and actual reported usage',async()=>{
 const decision=await chooseApplicationDecision(options(10));assert.equal(decision.candidate.id,candidate.id);assert.equal(decision.card.success_check,'Accepted value independently read');assert.equal(agentDecisionHistory(10)[0].cost,0.001);
});
test('a changed screenshot/page state rejects a late proposal before any action',async()=>{
 let reads=0;await assert.rejects(chooseApplicationDecision(options(11,{execute:async()=>({...snapshot,controls:[{accepted:String(++reads)}]})})),error=>error.code==='AGENT_STALE');
 assert.equal(agentDecisionHistory(11)[0].state,'stale');
});
test('changed facts or saved answers require new answer resolution, not replaying stale candidates',async()=>{
 let reads=0;await assert.rejects(chooseApplicationDecision(options(12,{revision:()=>++reads===1?'old':'new'})),error=>error.code==='AGENT_TASK_CHANGED');
});
test('stop while the model is responding cancels the pending decision',async()=>{
 let stopped=false;await assert.rejects(chooseApplicationDecision(options(13,{chat:async()=>{stopped=true;return {message:{content:JSON.stringify(card(candidate.id))}};},execute:async()=>{if(stopped)throw new Error('Task stopped');return snapshot;}})),/Task stopped/);
 assert.equal(agentDecisionHistory(13)[0].state,'cancelled');
});
test('model confidence cannot override failed independent verification',async()=>{
 const result=await performApplicationDecision(options(14),async()=>({clicked:true}),async()=>({ok:false,reason:'Accepted value did not match'}));
 assert.equal(result.checked.ok,false);assert.equal(agentDecisionHistory(14).at(-1).state,'failed');
});
test('shadow proposals are recorded separately from actual adapter execution',async()=>{
 const other=makeDecisionCandidate('fill_field','City',{target:'city',answer:'Austin'});
 const result=await performApplicationDecision(options(15,{mode:'shadow',candidates:[candidate,other],chat:async()=>({message:{content:JSON.stringify(card(other.id))}})}),async chosen=>chosen.id,async()=>({ok:true}));
 assert.equal(result.result,candidate.id);const history=agentDecisionHistory(15);assert.equal(history[0].state,'shadow');assert.equal(history[1].source,'adapter');assert.equal(history[1].state,'verified');
});
test('action, wall-clock, and unknown-cost limits survive repeated decision calls',()=>{
 const limits={maxActions:1,maxMs:1000,maxCost:1,maxUnknownCostCalls:1};checkAgentBudget(16,limits,100);
 recordAgentDecision(16,{phase:'field',pageKey:'p',revision:'r',candidate,card:card(candidate.id),source:'adapter'});
 assert.throws(()=>checkAgentBudget(16,limits,101),/action limit/);
 checkAgentBudget(17,limits,100);assert.throws(()=>checkAgentBudget(17,limits,1101),/time limit/);
 checkAgentBudget(18,limits,100);beginAgentAnalysis(18,'field');assert.throws(()=>checkAgentBudget(18,limits,101),/spend limit/);
});
test('malformed model output pauses without execution and is counted, not silently treated as free',async()=>{
 await assert.rejects(chooseApplicationDecision(options(19,{chat:async()=>({message:{content:'not JSON'}})})),/invalid JSON/);
 assert.equal(agentDecisionHistory(19)[0].state,'failed');assert.equal(agentDecisionHistory(19)[0].source,'model_error');
});
test('privacy consent does not transfer silently between jobs or employers',()=>{
 const first={job_url:'https://company.test/job/one'},second={job_url:'https://company.test/job/two'};
 assert.notEqual(answerScope(first,'I consent to the terms and conditions'),answerScope(second,'I consent to the terms and conditions'));
});

test('invalid budget settings fail closed instead of disabling spend limits',()=>{
 for(const value of ['NaN','Infinity','0','-1',''])assert.throws(()=>agentLimits({APPLICATION_AGENT_MAX_COST_USD:value}),/Invalid positive/);
 assert.equal(agentLimits({}).maxCost,2);
});

test('structured format constrains candidate IDs and repairs one malformed response before acting',async()=>{
 let calls=0;
 const choice=await chooseApplicationDecision(options(29,{chat:async request=>{calls++;assert.equal(request.responseFormat.type,'json_schema');assert.equal(request.responseFormat.json_schema.strict,true);assert.deepEqual(request.responseFormat.json_schema.schema.properties.candidate_id.enum,[candidate.id]);return {message:{content:calls===1?'{"candidate_id":':JSON.stringify(card(candidate.id))},usage:{cost:0.001}};}}));
 assert.equal(calls,2);assert.equal(choice.candidate.id,candidate.id);assert.equal(agentDecisionHistory(29).filter(row=>row.state==='failed').length,1);
});
test('truncation retries once even if the returned prefix looks parseable',async()=>{
 let calls=0;await chooseApplicationDecision(options(30,{chat:async()=>({finish_reason:++calls===1?'length':'stop',message:{content:JSON.stringify(card(candidate.id))}})}));assert.equal(calls,2);
});
