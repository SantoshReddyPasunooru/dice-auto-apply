import {beginTiming,timed,applicationTraceStopped} from './applicationPerformance.js';
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {config} from '../config/index.js';
import {acquireBrowser} from './browserOwnership.js';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export function modelSchedulerLimits(env=process.env){const positive=(key,fallback)=>{const n=Number(env[key]??fallback);if(!Number.isFinite(n)||n<=0)throw new Error('Invalid model scheduler setting: '+key);return n;};return {concurrency:Math.max(1,Math.min(2,Math.floor(positive('APPLICATION_MODEL_CONCURRENCY',1)))),rpm:positive('APPLICATION_MODEL_REQUESTS_PER_MINUTE',100000),tpm:positive('APPLICATION_MODEL_TOKENS_PER_MINUTE',100000000)};}
// Shared key-wide FIFO admission and rate reservations, independent of browser ownership.
export async function withModelRequestGate(apiKey,operation,request={}){
 const directory=path.join(config.dataDir,'model-request-gates'),key=createHash('sha256').update(apiKey).digest('hex'),file=path.join(directory,key+'.json');
 const limits=modelSchedulerLimits(),ticket=randomUUID(),deadline=Date.now()+90000;
 const estimated=Math.max(1,Math.ceil(request.estimatedTokens||500));if(estimated>limits.tpm)throw new Error('Model request exceeds configured token window; reduce the batch size.');
 const mutate=async action=>{let release;for(let retry=0;!release;retry++){try{release=acquireBrowser(key+':state',{directory});}catch(error){if(error.code!=='BROWSER_BUSY'||retry>100)throw error;await sleep(20);}}try{let state={};try{state=JSON.parse(fs.readFileSync(file,'utf8'));}catch{}const result=action(state);const temporary=file+'.'+process.pid+'.tmp';fs.writeFileSync(temporary,JSON.stringify(state),{mode:0o600});fs.renameSync(temporary,file);return result;}finally{release();}};
 const alive=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}};
 await mutate(state=>{state.queue=(state.queue||[]).filter(item=>Date.now()-item.at<90000&&alive(item.pid));state.queue.push({ticket,pid:process.pid,at:Date.now()});});
 const queueTiming=beginTiming('model.queue');let releaseSlot,admitted=false;
 try{
  while(!releaseSlot){
   if(applicationTraceStopped())throw new Error('Task stopped; queued model request cancelled');
   if(Date.now()>=deadline)throw new Error('AI provider queue is busy. Retry shortly; employer credentials are unaffected.');
   const readiness=await mutate(state=>{const now=Date.now();state.queue=(state.queue||[]).filter(item=>now-item.at<90000&&alive(item.pid));state.reservations=(state.reservations||[]).filter(item=>now-item.at<60000);const position=state.queue.findIndex(item=>item.ticket===ticket);const cap=state.reduced?1:limits.concurrency;return {wait:Math.max(0,(state.next||0)-now),eligible:position>=0&&position<cap&&state.reservations.length<limits.rpm&&state.reservations.reduce((sum,item)=>sum+item.tokens,0)+estimated<=limits.tpm,cap};});
   if(readiness.wait>60000)throw new Error('AI provider is cooling down until '+new Date(Date.now()+readiness.wait).toISOString()+'. Retry later; employer credentials are unaffected.');
   if(readiness.wait){await timed('model.cooldown',()=>sleep(Math.min(readiness.wait,1000)));continue;}
   if(readiness.eligible){for(let slot=0;slot<readiness.cap;slot++){try{releaseSlot=acquireBrowser(key+':slot:'+slot,{directory});break;}catch(error){if(error.code!=='BROWSER_BUSY')throw error;}}
    if(releaseSlot){const accepted=await mutate(state=>{const now=Date.now(),cap=state.reduced?1:limits.concurrency;state.reservations=(state.reservations||[]).filter(item=>now-item.at<60000);if((state.next||0)>now||state.queue.findIndex(item=>item.ticket===ticket)>=cap||state.reservations.length>=limits.rpm||state.reservations.reduce((sum,item)=>sum+item.tokens,0)+estimated>limits.tpm)return false;state.queue=state.queue.filter(item=>item.ticket!==ticket);state.reservations.push({ticket,at:now,tokens:estimated});state.next=now+1500;return true;});if(accepted){admitted=true;break;}releaseSlot();releaseSlot=null;}
   }
   await sleep(100);
  }
  queueTiming('ok');
  const cooldown=async(ms,rateLimited=false)=>mutate(state=>{state.next=Math.max(state.next||0,Date.now()+ms);if(rateLimited){state.reduced=true;state.successes=0;}});
  const reserveRetry=async()=>{while(true){if(applicationTraceStopped())throw new Error('Task stopped; model retry cancelled');if(Date.now()>=deadline)throw new Error('Model retry quota wait exceeded');const reserved=await mutate(state=>{const now=Date.now();state.reservations=(state.reservations||[]).filter(item=>now-item.at<60000);if((state.next||0)>now || state.reservations.length>=limits.rpm || state.reservations.reduce((sum,item)=>sum+item.tokens,0)+estimated>limits.tpm)return false;state.reservations.push({ticket:ticket+':retry:'+randomUUID(),at:now,tokens:estimated});state.next=now+1500;return true;});if(reserved)return;await timed('model.cooldown',()=>sleep(250));}};
  const result=await operation({sleep,cooldown,reserveRetry});
  await mutate(state=>{const reservation=state.reservations?.find(item=>item.ticket===ticket);if(reservation&&Number.isFinite(result?.usage?.total_tokens))reservation.tokens=result.usage.total_tokens;state.successes=(state.successes||0)+1;if(state.successes>=10)state.reduced=false;});
  return result;
 }catch(error){queueTiming('failed');throw error;}
 finally{if(releaseSlot){await mutate(state=>{state.next=Math.max(state.next||0,Date.now()+1500);});releaseSlot();}if(!admitted)await mutate(state=>{state.queue=(state.queue||[]).filter(item=>item.ticket!==ticket);});}
}
export function retryAfterMilliseconds(value,now=Date.now()){if(!value)return null;const seconds=Number(value);if(Number.isFinite(seconds)&&seconds>=0)return seconds*1000;const date=Date.parse(value);return Number.isFinite(date)?Math.max(0,date-now):null;}
