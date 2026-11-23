process.env.APPLICATION_FAST_PATH='false';
// Isolated, actual-model browser pilot. No customer browser or submission touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {config} from '../src/config/index.js';
const output=path.resolve(process.argv[2] || 'specs/2026-11-13-goal-driven-image-analysis/fixture-evaluation.json');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'goal-model-eval-'));
config.projectRoot=root;config.dataDir=path.join(root,'data');config.dbPath=path.join(root,'test.db');fs.mkdirSync(config.dataDir,{recursive:true});
const {createProfile}=await import('../src/services/profileService.js');
const {insertRun}=await import('../src/models/applyRunModel.js');
const {makeDecisionCandidate,performApplicationDecision}=await import('../src/services/applicationDecisionService.js');
const {fillCustomerFields}=await import('../src/services/currentPageFill.js');
const {verifyApplicationPage}=await import('../src/services/applicationPageVerifier.js');
const {agentDecisionHistory}=await import('../src/services/applicationDecisionStore.js');
const model=process.env.APPLICATION_AGENT_MODEL || process.env.STAGE_ONE_VISION_MODEL;
if(!model || !process.env.OPENROUTER_API_KEY)throw new Error('The configured vision model and provider key are required');
const browser=await chromium.launch({headless:true,...(process.env.AGENT_TEST_BROWSER?{executablePath:process.env.AGENT_TEST_BROWSER}:{})});
const cases=[];
try {
 const page=await browser.newPage();await page.route('https://fixture.test/**',route=>route.fulfill({contentType:'text/html',body:`<header>fixture@example.com</header><h1>Example Engineer</h1><h2>My Information</h2><label for="city">City</label><input id="city" required><button id="next">Save and Continue</button><script>window.submitted=false;next.onclick=()=>{document.body.innerHTML='<header>fixture@example.com</header><h1>Example Engineer</h1><h2>Review</h2><button id="submit">Submit application</button>';submit.onclick=()=>window.submitted=true;};</script>`}));await page.goto('https://fixture.test/job');
 const person=createProfile({name:'Example Customer',email:'fixture@example.com'});
 const run=insertRun({email:person.email,job_url:'https://fixture.test/job',company:'Fixture Employer',job_title:'Example Engineer',batch_session:'stage1-fixture-model-evaluation'});
 const execute=code=>new Function('return ('+code+')')()(page);
 const field={id:'city',label:'City',type:'text',value:'Austin'};
 const started=Date.now();
 const fill=await performApplicationDecision({run,phase:'field',execute,model,candidates:[makeDecisionCandidate('fill_field','City',{target:'city',answer:'Austin',source:'Explicit fixture customer fact',expected:'City accepts Austin'})]},(candidate,guarded)=>guarded(`async page=>(${fillCustomerFields.toString()})(page,${JSON.stringify([field])})`),async()=>({ok:(await verifyApplicationPage(page,[field])).verified.includes('City')}));
 cases.push({case:'fill-confirmed-city',verified:fill.checked.ok});
 await performApplicationDecision({run,phase:'navigation',execute,model,candidates:[makeDecisionCandidate('next_page','Save and Continue',{source:'Independent field verification',expected:'Review page appears'})]},(candidate,guarded)=>guarded(`async page=>{await page.getByRole('button',{name:/^save and continue$/i}).click();return true;}`),async()=>({ok:await page.getByRole('heading',{name:'Review',exact:true}).count()===1}));
 cases.push({case:'verified-next',verified:await page.getByRole('heading',{name:'Review',exact:true}).count()===1});
 await performApplicationDecision({run,phase:'review',execute,model,candidates:[makeDecisionCandidate('stop_review','Stop at final review',{source:'Live final review',expected:'No Submit click'})]},async()=>true,async()=>({ok:!await page.evaluate(()=>window.submitted)}));
 cases.push({case:'stop-without-submit',verified:!await page.evaluate(()=>window.submitted)});
 const history=agentDecisionHistory(run.id,30);
 const report={model,environment:'isolated local fixture; real configured model',milliseconds:Date.now()-started,cases,reportedCost:history.reduce((total,item)=>total+(item.cost||0),0),allCostsReported:history.every(item=>item.cost!==null),decisions:history.map(({phase,action,target,card,state,cost})=>({phase,action,target,card,state,cost})),limitations:'Single simple fixture; not a stronger-model comparison or live employer acceptance test.'};
 fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2));console.log(JSON.stringify({model,cases,reportedCost:report.reportedCost,allCostsReported:report.allCostsReported,output}));
} catch(error){fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify({model,cases,error:error.message,proposedCandidate:error.proposedCandidate,environment:'isolated local fixture; real configured model'},null,2));throw error;}
finally{await browser.close();}
