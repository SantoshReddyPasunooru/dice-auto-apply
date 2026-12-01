import { readQuestionOptions } from '../src/services/applicationQuestionOptions.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { inspectCustomerFields, fillCustomerFields } from '../src/services/currentPageFill.js';
import { verifyApplicationPage } from '../src/services/applicationPageVerifier.js';

test('real browser: choices, required fields, repeated labels and independent verification',async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.AGENT_TEST_BROWSER ? {executablePath:process.env.AGENT_TEST_BROWSER} : {})});
  try {
    const page=await browser.newPage();
    await page.setContent(`<form>
      <label for="first">First Name*</label><input id="first" required>
      <label for="country">Country*</label><button id="country" type="button" aria-haspopup="listbox" aria-controls="countries" aria-expanded="false">Choose</button>
      <div id="countries" role="listbox" hidden><div role="option">United Kingdom</div><div role="option">United States of America</div></div>
      <fieldset><legend>Previously employed here?*</legend><label><input id="yes" type="radio" name="history" required>Yes</label><label><input id="no" type="radio" name="history" required>No</label></fieldset>
      <label for="search">School</label><input id="search" role="combobox" value="Saved school">
      <label>Start Date<input id="job1"></label><label>Start Date<input id="job2"></label>
      <label><input type="checkbox" id="sms">SMS Opt-in</label>
      <button type="button" id="next">Save and Continue</button><button type="submit" onclick="window.submitted=true">Submit</button>
    </form><script>
      country.onclick=()=>{countries.hidden=!countries.hidden;country.setAttribute('aria-expanded',String(!countries.hidden))};
      for(const item of countries.children)item.onclick=()=>{country.textContent=item.textContent;countries.hidden=true;country.setAttribute('aria-expanded','false')};
    </script>`);
    const fields=await inspectCustomerFields(page);
    assert.equal(fields.filter(f=>f.label==='Start Date').length,2);
    const values={'First Name':'Santo','Country':'United States','Previously employed here?':'No','SMS Opt-in':'No'};
    const answers=fields.filter(f=>values[f.label]!=null).map(f=>({...f,value:values[f.label]}));
    assert.equal(answers.length,4);
    const result=await fillCustomerFields(page,answers);
    assert.deepEqual(result.unresolved,[]);
    const check=await verifyApplicationPage(page,answers);
    assert.equal(check.ok,true,JSON.stringify(check.issues));
    const search=await verifyApplicationPage(page,[{id:'search',label:'School',type:'custom-select',value:'Saved school'}]);
    assert.equal(search.ok,false,'typed search text must not pass as a selected school');
    await page.locator('#first').fill('Wrong person');
    assert.equal((await verifyApplicationPage(page,answers)).ok,false);
    assert.equal(await page.evaluate(()=>Boolean(window.submitted)),false);
  } finally {await browser.close();}
});

import { prepareApplication } from '../src/services/applicationController.js';
test('five consecutive Workday form fixtures reach final review without submitting',async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.AGENT_TEST_BROWSER?{executablePath:process.env.AGENT_TEST_BROWSER}:{})});
  try {
    for (let job = 1; job <= 5; job++) {
      const page = await browser.newPage();
      await page.setContent(`<main><h1>My Information</h1><label>City<input id="city" required></label><button id="next">Save and Continue</button></main><script>
        window.submitted=false;let step=0;
        document.addEventListener('click',e=>{if(e.target.id==='next'){step++;document.querySelector('main').innerHTML=step===1?'<h1>Application Questions</h1><label>Country<select id="country" required><option></option><option>United States</option></select></label><button id="next">Save and Continue</button>':'<h1>Review</h1><button id="submit" onclick="window.submitted=true">Submit application</button>';}});
      </script>`);
      let checkpoints=0;
      await prepareApplication({
        observe:async()=>({signature:await page.locator('h1').innerText(),controls:await page.locator('input,select').count(),review:await page.locator('#submit').count()>0,errors:0}),
        fill:async()=>{const fields=await inspectCustomerFields(page);const answers=fields.map(field=>({...field,value:field.id==='city'?'Austin':'United States'}));const result=await fillCustomerFields(page,answers);const checked=await verifyApplicationPage(page,answers);return {verified:checked.ok,unresolved:[...result.unresolved,...checked.issues]};},
        advance:async()=>page.locator('#next').click(),checkpoint:async()=>checkpoints++,report:async()=>{},isStopped:()=>false,wait:async()=>{}
      });
      assert.equal(checkpoints,2,`Job ${job} must complete both pages`);assert.equal(await page.locator('h1').innerText(),'Review');assert.equal(await page.evaluate(()=>window.submitted),false);
      await page.close();
    }
  } finally {await browser.close();}
});

test('Workday questionnaire legends identify generic Select One controls and an unlabeled textarea',async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.AGENT_TEST_BROWSER?{executablePath:process.env.AGENT_TEST_BROWSER}:{})});
  try {
    const page=await browser.newPage();
    await page.setContent(`<fieldset><legend><p>Export-control background.</p><p>Are you a U.S. citizen or national?*</p></legend><div><div><button type="button" id="citizen" aria-haspopup="listbox" aria-label=" Select One Required">Select One</button></div></div></fieldset>
    <fieldset><legend>Please list your country(ies) of citizenship and/or nationality*</legend><div><textarea id="nationality"></textarea></div></fieldset>
    <fieldset><legend>Are you legally authorized to work in the U.S. for any employer without restrictions?*</legend><div><button type="button" id="eligible" aria-haspopup="listbox" aria-label=" Select One Required">Select One</button></div></fieldset>
    <fieldset><legend>Will you now or in the future require sponsorship for employment visa status?*</legend><button type="button" id="sponsor" aria-haspopup="listbox" aria-label=" Select One Required" aria-controls="sponsor-options" aria-expanded="false">Select One</button><div id="sponsor-options" role="listbox" hidden><div role="option">Select One</div><div role="option">Yes</div><div role="option">No</div></div></fieldset>
    <script>sponsor.onclick=()=>{const list=document.getElementById('sponsor-options');list.hidden=!list.hidden;sponsor.setAttribute('aria-expanded',String(!list.hidden));};for(const option of document.getElementById('sponsor-options').children)option.onclick=()=>{sponsor.textContent=option.textContent;document.getElementById('sponsor-options').hidden=true;sponsor.setAttribute('aria-expanded','false');};</script>`);
    const fields=await inspectCustomerFields(page);
    assert.equal(fields.length,4);assert.equal(new Set(fields.map(field=>field.label)).size,4);
    assert.equal(fields.find(field=>field.id==='citizen').label,'Are you a U.S. citizen or national?');
    assert.ok(fields.every(field=>field.required));
    assert.match(fields.find(field=>field.id==='nationality').label,/country\(ies\)/);
    assert.deepEqual(await readQuestionOptions(page,fields.find(field=>field.id==='sponsor')),['Yes','No']);
    const answer={...fields.find(field=>field.id==='sponsor'),value:'Yes'};
    const result=await fillCustomerFields(page,[answer]);
    assert.deepEqual(result.filled,[answer.label]);
    const check=await verifyApplicationPage(page,[answer]);
    assert.ok(check.verified.includes(answer.label));
    assert.ok(check.issues.some(issue=>issue.label.includes('citizen')));
    assert.ok(check.issues.every(issue=>!/^Select One/.test(issue.label)));
  } finally {await browser.close();}
});

import { inspectAuthenticationActions } from '../src/services/applicationAuthenticationDecisions.js';
import { employerSigninLoop } from '../src/services/employerSigninLoop.js';
test('job workflow clicks Apply automatically before the header Sign In route',async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.AGENT_TEST_BROWSER?{executablePath:process.env.AGENT_TEST_BROWSER}:{})});
  try {
    const page=await browser.newPage();
    const jobUrl = 'https://fixture.example/jobs/1';
    await page.route(jobUrl, route => route.fulfill({ contentType: 'text/html', body: `<button id="header">Sign In</button><button id="apply">Apply</button><script>
      window.applyOpened=false;window.headerClicked=false;
      header.onclick=()=>window.headerClicked=true;
      apply.onclick=()=>{window.applyOpened=true;document.body.innerHTML='<label>Email<input type="email"></label><label>Password<input type="password"></label><button id="login">Sign In</button>';document.getElementById('login').onclick=()=>document.body.innerHTML='<span>customer@example.com</span><button>Sign Out</button>';};
    </script>` }));
    await page.goto(jobUrl);
    const actions = await inspectAuthenticationActions(page, jobUrl, 'customer@example.com', false);
    assert.deepEqual(actions.map(item => item.action), ['open_application']);
    const result=await employerSigninLoop(page,{email:'customer@example.com',password:'fixture-only',hasEmployerAccount:true,allowSignup:false});
    assert.equal(await page.evaluate(()=>window.applyOpened),true);
    assert.equal(await page.evaluate(()=>window.headerClicked),false);
    assert.equal(result.state,'waiting');
    await page.setContent('<h1>Job no longer available</h1><button>Sign In</button>');
    const expired = await inspectAuthenticationActions(page, jobUrl, 'customer@example.com', false);
    assert.deepEqual(expired.map(item => item.action), ['observe_auth']);
  } finally {await browser.close();}
});
