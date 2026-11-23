process.env.APPLICATION_FAST_PATH='false';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
process.env.DICE_PROJECT_ROOT=fs.mkdtempSync(path.join(os.tmpdir(),'goal-live-'));
process.env.DICE_DB_PATH=path.join(process.env.DICE_PROJECT_ROOT,'test.db');
fs.mkdirSync(path.join(process.env.DICE_PROJECT_ROOT,'data'),{recursive:true});
const {performApplicationDecision,makeDecisionCandidate,chooseApplicationDecision}=await import('../src/services/applicationDecisionService.js');
const {fillCustomerFields}=await import('../src/services/currentPageFill.js');
const {verifyApplicationPage}=await import('../src/services/applicationPageVerifier.js');
const {createProfile}=await import('../src/services/profileService.js');
const {insertRun}=await import('../src/models/applyRunModel.js');
const {agentDecisionHistory}=await import('../src/services/applicationDecisionStore.js');
const {inspectAuthenticationActions}=await import('../src/services/applicationAuthenticationDecisions.js');
const launch=()=>chromium.launch({headless:true,...(process.env.AGENT_TEST_BROWSER?{executablePath:process.env.AGENT_TEST_BROWSER}:{})});
function answer(id){return {candidate_id:id,observation:'A supported current-page control is visible',intended_result:'Prepare the selected application through review',reason:'Use the provided confirmed data and verify the website result',answer_source:'Confirmed customer data',success_check:'Independent browser verification',failure_alternative:'Pause rather than invent an answer or click Submit'};}

test('real decision loop supplies goal/screenshots/facts, fills, verifies Next and stops at review',async()=>{
 const browser=await launch();try{
  const page=await browser.newPage();await page.route('https://fixture.test/**',route=>route.fulfill({contentType:'text/html',body:`<h1>My Information</h1><label for="first">First Name</label><input id="first" required><button id="next">Save and Continue</button><script>window.submitted=false;next.onclick=()=>{document.body.innerHTML='<h1>Review</h1><button id="submit">Submit application</button>';document.querySelector('#submit').onclick=()=>window.submitted=true;};</script>`}));await page.goto('https://fixture.test/job');
  const person=createProfile({name:'Ada Example',email:'ada@fixture.test'});const run=insertRun({email:person.email,job_url:'https://fixture.test/job',batch_session:'stage1-goal-fixture'});
  // Run serialized browser callbacks against the real Playwright Page, as the CLI does.
  const actualExecute=code=>new Function('return ('+code+')')()(page);
  let requests=0;
  const chat=async request=>{requests++;assert.equal(request.messages[1].content[1].type,'image_url');const briefing=JSON.parse(request.messages[1].content[0].text.split('\nFor THIS decision')[0]);assert.match(briefing.goal,/NEVER SUBMIT/);assert.equal(briefing.customer.email,person.email);assert.equal(briefing.customerContext.customerEmail,person.email);assert.equal(briefing.customerContext.profile.name,'Ada Example');assert.ok(briefing.page.controls.some(control=>control.id==='first') || briefing.page.headings.includes('Review'));return {message:{content:JSON.stringify(answer(briefing.allowedActions[0].id))},usage:{cost:0.001}};};
  const field={id:'first',label:'First Name',type:'text',value:'Ada'};
  const filled=await performApplicationDecision({run,phase:'field',execute:actualExecute,chat,model:'fixture-model',candidates:[makeDecisionCandidate('fill_field','First Name',{target:'first',answer:'Ada',source:'Confirmed customer profile'})]},
   (candidate,guarded)=>guarded(`async page=>(${fillCustomerFields.toString()})(page,${JSON.stringify([field])})`),async()=>{const check=await verifyApplicationPage(page,[field]);return {ok:check.verified.includes('First Name')};});
  assert.equal(filled.checked.ok,true);
  await performApplicationDecision({run,phase:'navigation',execute:actualExecute,chat,model:'fixture-model',candidates:[makeDecisionCandidate('next_page','Save and Continue',{source:'Verified required fields'})]},
   (candidate,guarded)=>guarded(`async page=>{await page.getByRole('button',{name:/^save and continue$/i}).click();return true;}`),async()=>({ok:await page.locator('h1').innerText()==='Review'}));
  await performApplicationDecision({run,phase:'review',execute:actualExecute,chat,model:'fixture-model',candidates:[makeDecisionCandidate('stop_review','Stop at final review')]},async()=>true,async()=>({ok:await page.locator('h1').innerText()==='Review'}));
  assert.equal(requests,3);assert.equal(await page.evaluate(()=>window.submitted),false);assert.equal(agentDecisionHistory(run.id).filter(item=>item.state==='verified').length,3);
 }finally{await browser.close();}
});
test('a changed real page cannot receive an action chosen for the previous screenshot',async()=>{
 const browser=await launch();try{const page=await browser.newPage();await page.route('https://stale.test/**',route=>route.fulfill({contentType:'text/html',body:'<h1>First page</h1><label>City<input id="city"></label>'}));await page.goto('https://stale.test/job');
  const person=createProfile({name:'Grace Example',email:'grace@fixture.test'});const run=insertRun({email:person.email,job_url:'https://stale.test/job',batch_session:'stage1-stale-fixture'});
  const candidate=makeDecisionCandidate('fill_field','City',{target:'city',answer:'Austin'});
  await assert.rejects(chooseApplicationDecision({run,phase:'field',candidates:[candidate],model:'fixture-model',execute:code=>new Function('return ('+code+')')()(page),chat:async()=>{await page.locator('h1').evaluate(node=>node.textContent='Different page');return {message:{content:JSON.stringify(answer(candidate.id))}};}}),error=>error.code==='AGENT_STALE');
  assert.equal(await page.locator('#city').inputValue(),'');
 }finally{await browser.close();}
});
test('authentication offers only actual supported controls and never exposes password values',async()=>{
 const browser=await launch();try{const page=await browser.newPage();await page.route('https://auth.test/**',route=>route.fulfill({contentType:'text/html',body:'<button>Apply</button><button>Sign In</button>'}));await page.goto('https://auth.test/job');
  assert.deepEqual((await inspectAuthenticationActions(page,page.url(),'ada@fixture.test',false)).map(action=>action.action),['open_signin']);
  await page.setContent('<label>Email<input type="email"></label><label>Password<input type="password" value="never-send-this"></label><button>Sign In</button>');
  const actions=await inspectAuthenticationActions(page,page.url(),'ada@fixture.test',false);assert.equal(actions[0].action,'authenticate');assert.equal(JSON.stringify(actions).includes('never-send-this'),false);
 }finally{await browser.close();}
});

test('joined header settings text does not falsely reject the exact signed-in customer',async()=>{
 const {observeDecisionPage}=await import('../src/services/applicationDecisionObservation.js');
 const browser=await launch();try{const page=await browser.newPage();await page.route('https://identity.test/**',route=>route.fulfill({contentType:'text/html',body:'<header><span>English</span><span>Settings</span><button>ada@fixture.test</button><span>Candidate Home</span></header><h1>Application</h1>'}));await page.goto('https://identity.test/job');
 const result=await observeDecisionPage(page,'https://identity.test',false,'ada@fixture.test');assert.equal(result.identity.expectedEmailVisible,true);
 await assert.rejects(observeDecisionPage(page,'https://identity.test',false,'other@fixture.test'),/identity does not match/);
 }finally{await browser.close();}
});

test('signed-in handoff waits for page hydration and clicks Apply exactly once',async()=>{
 const {signedInApplicationEntry}=await import('../src/services/signedInApplicationEntry.js');
 const browser=await launch();try{const page=await browser.newPage();await page.route('https://entry.test/**',route=>route.fulfill({contentType:'text/html',body:`<div id="root">Loading</div><script>window.applies=0;setTimeout(()=>{root.innerHTML='<header><button>ada@fixture.test</button></header><h1>Selected Job</h1><button id="apply">Apply</button>';apply.onclick=()=>{window.applies++;root.innerHTML='<button>Apply Manually</button>';};},400);</script>`}));await page.goto('https://entry.test/en-US/job/123');
 const result=await signedInApplicationEntry(page,'https://entry.test/job/123','ada@fixture.test');assert.equal(result.ready,true);assert.equal(result.next,'apply_manually');assert.equal(await page.evaluate(()=>window.applies),1);
 }finally{await browser.close();}
});

test('accepted country phone-code token verifies without refilling the selector',async()=>{
 const browser=await launch();try{const page=await browser.newPage();await page.setContent('<div data-automation-id="formField-phoneCode"><label for="code">Country Phone Code</label><input id="code"><ul data-automation-id="selectedItemList"><li data-automation-id="selectedItem">United States of America (+1)</li></ul></div>');
 const result=await verifyApplicationPage(page,[{id:'code',label:'Country Phone Code',type:'custom-select',value:'+1'}]);assert.equal(result.ok,true);
 }finally{await browser.close();}
});

test('legal and preferred names are distinct field bindings',async()=>{
 const {inspectCustomerFields}=await import('../src/services/currentPageFill.js');const browser=await launch();try{const page=await browser.newPage();await page.setContent('<label for="name--legalName--firstName">First Name</label><input id="name--legalName--firstName"><label for="name--preferredName--firstName">First Name</label><input id="name--preferredName--firstName">');const fields=await inspectCustomerFields(page);assert.deepEqual(fields.map(field=>field.label),['First Name','Preferred First Name']);}finally{await browser.close();}
});

test('referral fallback follows nested groups and verifies an actual leaf',async()=>{
 const {selectReferralSource,isReferralSource}=await import('../src/services/referralSourceSelection.js');assert.equal(isReferralSource('How Did You Hear About Us?'),true);assert.equal(isReferralSource('Are you legally authorized to work?'),false);
 const browser=await launch();try{const page=await browser.newPage();await page.setContent(`<div data-automation-id="formField-source"><label for="source">How Did You Hear About Us?</label><input id="source" role="combobox" aria-controls="choices"><div id="token"></div></div><div role="listbox" id="choices" hidden></div><script>source.onclick=()=>{choices.hidden=false;choices.innerHTML='<div role="option" id="group">Job Boards</div>';group.onclick=()=>{choices.innerHTML='<div role="option" id="leaf">Other Job Board</div>';leaf.onclick=()=>{token.innerHTML='<span data-automation-id="selectedItem">Other Job Board</span>';choices.hidden=true;};};};</script>`);
 assert.equal(await selectReferralSource(page,{id:'source'}),'Other Job Board');const verified=await verifyApplicationPage(page,[{id:'source',label:'How Did You Hear About Us?',type:'custom-select',value:'Other Job Board'}]);
 assert.equal(verified.ok,true);
 assert.equal(await page.locator('[data-automation-id="selectedItem"]').innerText(),'Other Job Board');
 }finally{await browser.close();}
});

test('referral random selector clears stale LinkedIn search instead of typing it again',async()=>{
 const {selectReferralSource}=await import('../src/services/referralSourceSelection.js');const browser=await launch();try{const page=await browser.newPage();await page.setContent(`<div data-automation-id="formField-source"><input id="source" role="combobox" value="LinkedIn" aria-controls="choices"><div id="token"></div></div><div role="listbox" id="choices" hidden><div role="option" id="leaf">Any Available Source</div></div><script>window.typed=[];source.oninput=()=>window.typed.push(source.value);source.onclick=()=>{choices.hidden=!!source.value;};leaf.onclick=()=>{token.innerHTML='<span data-automation-id="selectedItem">Any Available Source</span>';choices.hidden=true;};</script>`);assert.equal(await selectReferralSource(page,{id:'source'}),'Any Available Source');assert.deepEqual(await page.evaluate(()=>window.typed),['']);}finally{await browser.close();}
});

test('degree option discovery scrolls a virtual list to reveal MS',async()=>{
 const {readQuestionOptions}=await import('../src/services/applicationQuestionOptions.js');const {matchEducationOption}=await import('../src/services/educationOptionMatch.js');const browser=await launch();try{const page=await browser.newPage();await page.setContent(`<button id="degree" aria-controls="list">Select One</button><div id="list" role="listbox" style="height:100px;overflow:auto;display:none"><div style="height:400px"><div role="option">GED</div><div role="option">HS</div><div role="option">BS</div></div></div><script>degree.onclick=()=>list.style.display='block';list.onscroll=()=>{if(list.scrollTop>30&&!document.querySelector('#ms'))list.firstElementChild.insertAdjacentHTML('beforeend','<div role="option" id="ms">MS</div>');};</script>`);const options=await readQuestionOptions(page,{id:'degree',type:'custom-select'});assert.ok(options.includes('MS'));assert.equal(matchEducationOption('Degree','Masters',options,{savedDegrees:['M.S in Computer Science']}),'MS');}finally{await browser.close();}
});

test('shared contextual resolver fills and independently verifies unrelated option controls',async()=>{
 const {resolveContextualAnswer}=await import('../src/services/contextualAnswerResolver.js');const browser=await launch();try{const page=await browser.newPage();await page.setContent('<label for="phone">Phone Device Type</label><select id="phone"><option>Home</option><option>Mobile</option></select><label for="country">Country</label><select id="country"><option>Canada</option><option>USA</option></select><label for="degree">Degree</label><select id="degree"><option>BS</option><option>MA</option><option>MS</option></select>');const context={profile:{degree:'Masters'},savedAnswers:{Degree:'M.S in Computer Science'}};const intended=[];for(const field of [{id:'phone',label:'Phone Device Type',value:'Cell Phone',options:['Home','Mobile']},{id:'country',label:'Country',value:'United States',options:['Canada','USA']},{id:'degree',label:'Degree',value:'Masters',options:['BS','MA','MS']}]){const result=await resolveContextualAnswer({field,context,run:{job_url:'https://fixture.test/job'},value:field.value});assert.equal(result.status,'resolved');intended.push({...field,type:'select-one',value:result.value});}const filled=await fillCustomerFields(page,intended);assert.equal(filled.unresolved.length,0);assert.equal((await verifyApplicationPage(page,intended)).ok,true);}finally{await browser.close();}
});

test('text batch stops before its next mutation when the page shape changes',async()=>{
 const {fillApplicationTextBatch}=await import('../src/services/applicationTextBatch.js');const browser=await launch();try{const page=await browser.newPage();await page.route('https://batch.test/**',route=>route.fulfill({contentType:'text/html',body:'<h1>Contact</h1><label for="one">One</label><input id="one"><label for="two">Two</label><input id="two"><script>one.onchange=()=>{const input=document.createElement("input");input.id="revealed";document.body.append(input);};</script>'}));await page.goto('https://batch.test/job');const pageKey=JSON.stringify(['/job',['Contact'],[]]);const result=await fillApplicationTextBatch(page,[{id:'one',label:'One',value:'first'},{id:'two',label:'Two',value:'second'}],{origin:'https://batch.test',pageKey});assert.equal(result.rescan,true);assert.equal(await page.locator('#two').inputValue(),'');}finally{await browser.close();}
});

test('Yes/No dropdown ignores Yes tokens selected in other fields',async()=>{
 const browser=await launch();try{const page=await browser.newPage();await page.setContent(`<div><ul role="listbox" data-automation-id="selectedItemList"><li role="option" data-automation-id="selectedItem">Yes</li></ul></div><div data-automation-id="formField-question"><label for="answer">Are you eligible to work in the country in which this position is located?</label><button id="answer" aria-haspopup="listbox" aria-expanded="false">Select One</button></div><div id="popup" role="listbox" hidden><div role="option" id="yes">Yes</div><div role="option" id="no">No</div></div><script>answer.onclick=()=>{popup.hidden=false;answer.setAttribute('aria-expanded','true');};yes.onclick=()=>{answer.textContent='Yes';answer.setAttribute('aria-expanded','false');popup.hidden=true;};</script>`);const intended=[{id:'answer',label:'Are you eligible to work in the country in which this position is located?',type:'custom-select',value:'Yes'}];const filled=await fillCustomerFields(page,intended);assert.equal(filled.unresolved.length,0);assert.equal((await verifyApplicationPage(page,intended)).verified.includes(intended[0].label),true);}finally{await browser.close();}
});

test('questionnaire declarations resolve explicit facts and select multiple Yes/No controls',async()=>{
 const {declarationAnswer}=await import('../src/services/applicationDeclarations.js');const profile={work_eligible:'Yes',work_auth:'F1-Stem OPT',needs_sponsorship:false,over_18:'Yes',can_perform_essential_functions:'Yes',meets_preferred_qualifications:'Yes',military_service_status:'No',military_spouse_status:'No',employment_restrictions:'No'};
 const labels=['Are you eligible to work in the country in which this position is located?','Will you, now or in the future, require any immigration related support or sponsorship from Capital One to maintain U.S. work authorization? Please note, immigration related support does include documentation needed for F-1 OPT, F-1 STEM OPT, F-1 CPT and J-1.','Are you age 18 or over?','Are you able to perform the essential functions of the job, with or without reasonable accommodations?','Do you meet the Preferred Qualifications for this role as specified in the job description?','Are you currently serving, or have you served in the Armed Forces of the United States of America?','Are you a spouse or partner of someone serving, or who served in the Armed Forces of the United States of America?','Are you currently under any form of agreement or policy which would prohibit or restrict your employment?'];
 const browser=await launch();try{const page=await browser.newPage();const html=labels.map((label,i)=>`<div data-automation-id="formField-q${i}"><label for="q${i}">${label}*</label><button id="q${i}" type="button" aria-haspopup="listbox" aria-controls="list${i}" aria-expanded="false">Select One</button><div id="list${i}" role="listbox" hidden><div role="option" onclick="q${i}.textContent='Yes';q${i}.setAttribute('aria-expanded','false');list${i}.hidden=true">Yes</div><div role="option" onclick="q${i}.textContent='No';q${i}.setAttribute('aria-expanded','false');list${i}.hidden=true">No</div></div></div>`).join('');await page.setContent(html+'<button id="submit">Submit application</button><script>window.submitted=false;submit.onclick=()=>window.submitted=true;'+labels.map((_,i)=>`q${i}.onclick=()=>{q${i}.setAttribute('aria-expanded','true');list${i}.hidden=false;};`).join('')+'</script>');const intended=labels.map((label,i)=>({id:'q'+i,label,type:'custom-select',value:declarationAnswer(label,profile).value}));const result=await fillCustomerFields(page,intended);assert.equal(result.unresolved.length,0);assert.equal((await verifyApplicationPage(page,intended)).ok,true);assert.equal(await page.evaluate(()=>window.submitted),false);}finally{await browser.close();}
});
