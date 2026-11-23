import {agentDecisionHistory} from './applicationDecisionStore.js';
import {makeDecisionCandidate,performApplicationDecision} from './applicationDecisionService.js';
export async function inspectAuthenticationActions(page,jobUrl,email,observeOnly){
 if(new URL(page.url()).origin!==new URL(jobUrl).origin)throw new Error('Employer authentication page changed');
 const body=(await page.locator('body').innerText()).toLowerCase();
 const passwords=await page.locator('input[type="password"]:visible').count();
 const notice=/wrong email|incorrect password|invalid password|account.*locked|verify your|verification code|captcha|access denied|already.*registered|account already exists/.test(body);
 const identity=await page.getByText(email,{exact:true}).filter({visible:true}).count()>0;
 if(notice||identity||observeOnly)return [{action:'observe_auth',label:'Inspect the employer account response',source:'Current account response and durable account history',expected:'Read the next account state without another password attempt'}];
 if(passwords)return [{action:'authenticate',label:passwords>1?'Prepare the supported employer account form':'Use the saved employer sign-in',source:'Stored employer credentials, handled outside the model',expected:'Submit at most one permitted account transaction and inspect its response'}];
 const patterns={open_application:/^apply$|^apply now$/i,apply_manually:/^apply manually$/i,email:/^sign in with email$|^continue with email$/i,google:/^sign in with google$|^continue with google$/i,open_signin:/^sign in$|^log in$/i};
 const result=[];
 for(const [action,name] of Object.entries(patterns)){
  if(action==='open_application' && new URL(page.url()).pathname.replace(/^\/[a-z]{2}-[A-Z]{2}\//,'/')!==new URL(jobUrl).pathname.replace(/^\/[a-z]{2}-[A-Z]{2}\//,'/'))continue;
  const target=page.getByRole('button',{name}).or(page.getByRole('link',{name})).filter({visible:true});
  if(await target.count()===1)result.push({action,label:action==='open_application'?'Open this selected job application':action.replaceAll('_',' '),source:'Unique visible employer control',expected:'The selected route opens on the current employer page'});
 }
 const signIn=result.find(item=>item.action==='open_signin');
 // A visible sign-in route takes priority over Apply for a signed-out customer.
 if(signIn)return [signIn];
 return result.length?result:[{action:'observe_auth',label:'Inspect the unfamiliar account screen',source:'Current employer page',expected:'Identify a supported state or explain the need for help'}];
}
export async function decideAuthenticationStep({run,execute,observeOnly,act}){
 let actions=await execute(`async page=>(${inspectAuthenticationActions.toString()})(page,${JSON.stringify(run.job_url)},${JSON.stringify(run.email)},${Boolean(observeOnly)})`);
 const failed=agentDecisionHistory(run.id,50).filter(item=>item.phase==='authentication'&&item.state==='failed');
 const google=actions.find(item=>item.action==='google'),email=actions.find(item=>item.action==='email');
 if(google && !failed.some(item=>item.action==='google'))actions=[google];
 else if(email)actions=[email];
 // Waiting for an already submitted transaction is read-only. Do not spend a
 // new model decision or repeat the transaction on every unchanged poll.
 if(actions?.length===1 && actions[0].action==='observe_auth')return act('observe_auth');
 let planned;try{planned=await performApplicationDecision({run,phase:'authentication',execute,candidates:(actions||[]).map(item=>makeDecisionCandidate(item.action,item.label,item))},
  async(candidate,guardedExecute)=>act(candidate.action,guardedExecute),
  async(result,candidate)=>{
   if(!result?.state || result.state==='error' || /rejected|locked|could not|not available|control changed/i.test(result.message||''))return {ok:false,reason:result?.message || 'Account state could not be read'};
   let observed;
   for(let poll=0;poll<16;poll++){
   observed=await execute(`async page=>({passwords:await page.locator('input[type="password"]:visible').count(),application:new URL(page.url()).pathname.includes('/apply/'),identity:await page.getByText(${JSON.stringify(run.email)},{exact:true}).filter({visible:true}).count()>0,providers:await page.getByRole('button',{name:/^(?:sign in|continue) with (?:google|email)$/i}).or(page.getByRole('link',{name:/^(?:sign in|continue) with (?:google|email)$/i})).filter({visible:true}).count(),google:page.context().pages().some(tab=>!tab.isClosed()&&new URL(tab.url()).hostname==='accounts.google.com'),manual:await page.getByRole('button',{name:/^apply manually$/i}).or(page.getByRole('link',{name:/^apply manually$/i})).filter({visible:true}).count()})`);
   if(observed.identity||observed.passwords>0||observed.google||observed.manual>0||observed.application||(candidate.action==='open_signin'&&observed.providers>0))break;
   await new Promise(resolve=>setTimeout(resolve,250));
   }
   if(result.state==='waiting')return {ok:observed.identity,reason:'Matching employer account identity independently observed'};
   if(candidate.action==='authenticate')return {ok:true,pending:!!result.attempted,reason:result.attempted?'One account transaction sent; waiting for independently verified identity':result.message};
   const ok=candidate.action==='google'?observed.google:candidate.action==='email'?observed.passwords>0:candidate.action==='open_signin'?observed.passwords>0||observed.providers>0:candidate.action==='apply_manually'?observed.application||observed.passwords>0:observed.application||observed.manual>0||observed.passwords>0;
   return {ok,reason:ok?'Expected account/application route independently observed':'Account route did not produce its expected page'};
  });
 }catch(error){if(/Account route did not produce/.test(error.message)&&actions[0]?.action==='google')return {state:'awaiting_auth',message:'Google sign-in did not open a supported route. Re-observing available email sign-in fallback.'};throw error;}
 return planned.result;
}
