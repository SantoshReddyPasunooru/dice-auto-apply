process.env.APPLICATION_RESOLUTION_CACHE='false';
import test from 'node:test';import assert from 'node:assert/strict';
import {resolveContextualAnswer} from '../src/services/contextualAnswerResolver.js';
const run={job_url:'https://employer.test/job/1'};
const context={profile:{email:'ada@example.test',phone_device_type:'Cell Phone',country:'United States',degree:'Masters'},savedAnswers:{Degree:'M.S in Computer Science'}};
const resolve=(label,value,options,extra={})=>resolveContextualAnswer({field:{label,options},value,context,run,...extra});
test('one resolver matches equivalent choices across unrelated form fields',async()=>{
 for(const [label,value,options,wanted] of [['Phone Device Type','Cell Phone',['Mobile','Home'],'Mobile'],['Country','United States',['USA','Canada'],'USA'],['Degree','Masters',['MA','MS','BS'],'MS'],['Can you travel?','true',['Yes','No'],'Yes']]){const answer=await resolve(label,value,options);assert.equal(answer.value,wanted);assert.equal(answer.status,'resolved');assert.equal(answer.evidenceValue,value);}
});
test('contextual model may select only a current website option grounded in the supplied answer',async()=>{
 let requests=0;const answer=await resolve('Availability','Immediate',['Within two weeks','Available now'],{chooseEquivalent:async request=>{requests++;assert.equal(request.intended,'Immediate');assert.equal(request.context.profile.email,'ada@example.test');return 'Available now';}});assert.equal(answer.value,'Available now');assert.equal(answer.strategy,'contextual_model_equivalence');assert.equal(requests,1);
 assert.equal((await resolve('Availability','Immediate',['Available now'],{chooseEquivalent:async()=> 'Invented option'})).status,'unresolved');
});
test('unknown facts and protected declaration mismatches never invoke semantic guessing',async()=>{
 let called=false;const chooseEquivalent=async()=>{called=true;return 'No';};
 assert.equal((await resolve('Will you require sponsorship?',undefined,['Yes','No'],{chooseEquivalent})).status,'missing');
 assert.equal((await resolve('Are you authorized without restrictions?','F1 OPT',['Yes','No'],{chooseEquivalent})).status,'unresolved');
 assert.equal(called,false);
});
test('context retrieves facts without a pre-supplied field value and preserves free text',async()=>{
 assert.equal((await resolve('Phone Device Type',undefined,['Mobile','Home'])).value,'Mobile');
 assert.equal((await resolve('School or University','Example University',[])).value,'Example University');
});

test('unmapped paraphrases can retrieve an offered profile fact before option matching',async()=>{
 const result=await resolve('When could you join?',undefined,[],{chooseFact:async()=>({value:'Immediately',source:'Customer profile: available_to_start'})});assert.equal(result.value,'Immediately');assert.equal(result.source,'Customer profile: available_to_start');
});
test('missing known fields and unbound record dates do not borrow unrelated profile facts',async()=>{
 let calls=0;const chooseFact=async()=>{calls++;return {value:'+1',source:'Wrong source'};};
 for(const label of ['Phone Extension','From','To (Actual or Expected)'])assert.equal((await resolve(label,undefined,[],{chooseFact})).status,'missing');assert.equal(calls,0);
});
