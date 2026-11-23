import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DICE_PROJECT_ROOT=fs.mkdtempSync(path.join(os.tmpdir(),'model-rate-'));
const {chatOllama}=await import('../src/services/ollamaChat.js');
const {retryAfterMilliseconds}=await import('../src/services/modelRequestGate.js');
test('Retry-After supports seconds and HTTP dates',()=>{
 assert.equal(retryAfterMilliseconds('3'),3000);
 assert.equal(retryAfterMilliseconds('Fri, 13 Nov 2026 12:00:00 GMT',Date.parse('2026-11-13T11:59:55Z')),5000);
 assert.equal(retryAfterMilliseconds('bad'),null);
});
test('429 retries only the model request and returns successful result',async()=>{
 let calls=0;const result=await chatOllama({apiKey:'retry-fixture',messages:[],fetchImpl:async()=>++calls<3?{ok:false,status:429,headers:new Headers({'retry-after':'0'})}:{ok:true,json:async()=>({choices:[{message:{content:'okay'}}]})}});
 assert.equal(calls,3);assert.equal(result.message.content,'okay');
});
test('long provider cooldown pauses without immediate repeated requests',async()=>{
 let calls=0;const options={apiKey:'long-fixture',messages:[],fetchImpl:async()=>{calls++;return {ok:false,status:429,headers:new Headers({'retry-after':'120'})};}};
 await assert.rejects(chatOllama(options),error=>error.code==='MODEL_RATE_LIMIT'&&error.retryAfterMs===120000);
 await assert.rejects(chatOllama(options),/cooling down/);assert.equal(calls,1);
});
test('non-rate-limit authentication failure is not retried',async()=>{
 let calls=0;await assert.rejects(chatOllama({apiKey:'auth-fixture',messages:[],fetchImpl:async()=>{calls++;return {ok:false,status:401};}}),/401/);assert.equal(calls,1);
});
