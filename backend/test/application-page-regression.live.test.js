import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
process.env.DICE_PROJECT_ROOT=fs.mkdtempSync(path.join(os.tmpdir(),'page-regression-'));
process.env.DICE_DB_PATH=path.join(process.env.DICE_PROJECT_ROOT,'test.db');
const {inspectCustomerFields,fillCustomerFields}=await import('../src/services/currentPageFill.js');
const {verifyApplicationPage}=await import('../src/services/applicationPageVerifier.js');
const {selectApplicationDate}=await import('../src/services/applicationCalendar.js');
const {attachApplicationResume,applicationResume}=await import('../src/services/applicationResume.js');
const {getDb}=await import('../src/db/database.js');
const {setPageIssues,observePageKey,pageIssues}=await import('../src/services/applicationPageIssues.js');
const launch=()=>chromium.launch({headless:true,...(process.env.AGENT_TEST_BROWSER?{executablePath:process.env.AGENT_TEST_BROWSER}:{})});

test('disability checkbox alternatives form one question; one selected answer passes verification',async()=>{
 const browser=await launch();try{const page=await browser.newPage();await page.setContent(`<fieldset><legend>Disability</legend><label><input id="yes-disabilityStatus" type="checkbox" aria-required="true">Yes, I have a disability, or have had one in the past</label><label><input id="no-disabilityStatus" type="checkbox" aria-required="true">No, I do not have a disability and have not had one in the past</label><label><input id="decline-disabilityStatus" type="checkbox" aria-required="true">I do not want to answer</label></fieldset>`);
 const fields=await inspectCustomerFields(page);assert.equal(fields.length,1);assert.equal(fields[0].type,'exclusive-choice');
 const answer={...fields[0],value:fields[0].options[1]};assert.deepEqual((await fillCustomerFields(page,[answer])).unresolved,[]);
 assert.equal((await verifyApplicationPage(page,[answer])).ok,true);
 await page.locator('#yes-disabilityStatus').check();assert.equal((await verifyApplicationPage(page,[answer])).ok,false,'two selected choices must not pass');
 }finally{await browser.close();}
});
test('a custom-select cosmetic clear button must not make verification see two matches for one filled field',async()=>{
 // Confirmed live (Workday "Voluntary Disclosures" gender/Hispanic-or-Latino fields):
 // once a custom-select combobox has a value, Workday renders a plain clear-selection
 // button right alongside it that shares the SAME computed label (both sit under the
 // same formField container, and the shared legend wins over either node's own
 // aria-label when picking which text to use) -- verifyApplicationPage's own node
 // filter used to include that plain button (unlike inspectCustomerFields, which
 // already excluded it), so a correctly filled field falsely failed verification.
 const browser=await launch();try{const page=await browser.newPage();await page.setContent(`<div data-automation-id="formField-gender"><div data-automation-id="formLabel">Gender*</div><button id="genderSelect" role="combobox" aria-haspopup="listbox" aria-expanded="false">Male</button><button id="genderClear" type="button">×</button></div>`);
 const fields=await inspectCustomerFields(page);assert.equal(fields.length,1,'inspectCustomerFields should already exclude the cosmetic clear button');
 const answer={...fields[0],value:'Male'};
 const result=await verifyApplicationPage(page,[answer]);
 assert.equal(result.ok,true,'a genuinely filled custom-select should verify successfully, not report "could not uniquely identify"');
 assert.deepEqual(result.issues,[]);
 }finally{await browser.close();}
});
test('segmented date is selected through its calendar and independently verified',async()=>{
 const browser=await launch();try{const page=await browser.newPage();await page.setContent(`<div data-automation-id="formField-dateSignedOn"><label>Date*</label><div id="dateSignedOn" data-automation-id="dateInputWrapper"><input aria-label="Month" value=""><input aria-label="Day" value=""><input aria-label="Year" value=""><button aria-label="Calendar" onclick="document.getElementById('picker').hidden=false">Calendar</button></div><div id="picker" data-automation-id="datePicker" hidden>November 2026<button data-automation-id="datePickerSelectedToday" onclick="const inputs=document.querySelectorAll('#dateSignedOn input');[...inputs].forEach((n,i)=>n.value=['11','13','2026'][i]);this.parentElement.hidden=true;">13</button></div></div>`);
 const fields=await inspectCustomerFields(page);assert.equal(fields.length,1);assert.equal(fields[0].type,'calendar-date');
 assert.equal((await selectApplicationDate(page,fields[0],'2026-11-13')).verified,true);
 assert.equal((await verifyApplicationPage(page,[{...fields[0],value:'2026-11-13'}])).ok,true);
 }finally{await browser.close();}
});
test('hidden resume uploader must acknowledge the selected file; retries do not duplicate it',async()=>{
 const browser=await launch();try{const page=await browser.newPage();const file=path.join(process.env.DICE_PROJECT_ROOT,'optimized.pdf');fs.writeFileSync(file,'fixture');
 await page.setContent(`<section><h2>Resume/CV</h2><input id="resumeUpload" type="file" style="display:none" onchange="window.uploads=(window.uploads||0)+1;document.getElementById('ack').textContent=this.files[0].name"><span id="ack"></span></section>`);
 const resume={path:file,name:'optimized.pdf'};assert.equal((await attachApplicationResume(page,resume)).verified,true);assert.equal((await attachApplicationResume(page,resume)).verified,true);assert.equal(await page.evaluate(()=>window.uploads),1);
 }finally{await browser.close();}
});
test('resume selection uses the current customer/job optimization and refuses a missing optimized file',()=>{
 const db=getDb();db.exec('PRAGMA foreign_keys=OFF');const optimized=path.join(process.env.DICE_PROJECT_ROOT,'specific-optimized.pdf'),base=path.join(process.env.DICE_PROJECT_ROOT,'base.pdf');fs.writeFileSync(optimized,'fixture');fs.writeFileSync(base,'fixture');
 db.prepare('INSERT INTO job_resume_preps(job_url,customer_email,resume_path) VALUES (?,?,?)').run('https://example.com/job','a@example.com',optimized);
 db.prepare('INSERT INTO job_resume_preps(job_url,customer_email,resume_path) VALUES (?,?,?)').run('https://example.com/job','b@example.com','/other-customer.pdf');
 const run={id:1,job_url:'https://example.com/job',email:'a@example.com'};assert.equal(applicationResume(run,{default_resume:base}).path,optimized);fs.unlinkSync(optimized);assert.throws(()=>applicationResume(run,{default_resume:base}),/optimized resume file is missing/);
});
test('page issue list is shared and old-page blockers are not reused after navigation',()=>{
 setPageIssues(1,'disclosures',[{label:'Ethnicity',reason:'Choose the exact website option',options:['A','B']}]);observePageKey(1,'disclosures');assert.equal(pageIssues(1).issues[0].label,'Ethnicity');observePageKey(1,'disability');assert.deepEqual(pageIssues(1).issues,[]);assert.equal(pageIssues(1).changed,true);
});

test('resume recovery stops at My Experience instead of skipping past an unmounted uploader',async()=>{
 const {returnToResumePage}=await import('../src/services/applicationResumeRepair.js');const browser=await launch();try{const page=await browser.newPage();await page.setContent('<main></main>');await page.evaluate(()=>{const stages=['Review','Self Identify','My Experience'];window.step=0;window.submitted=false;window.draw=()=>{document.querySelector('main').innerHTML='<h1>'+stages[window.step]+'</h1><button id="back">Back</button>'+(window.step===0?'<button id="submit">Submit</button>':'');document.querySelector('#back').onclick=()=>{window.step++;window.draw();};if(document.querySelector('#submit'))document.querySelector('#submit').onclick=()=>window.submitted=true;};window.draw();});assert.equal(await returnToResumePage(page,'null'),true);assert.equal(await page.locator('h1').innerText(),'My Experience');assert.equal(await page.evaluate(()=>window.submitted),false);}finally{await browser.close();}
});

test('delayed Escape closure must not reopen a correctly selected dropdown',async()=>{
 const {closeApplicationMenus}=await import('../src/services/applicationMenus.js');const browser=await launch();try{const page=await browser.newPage();await page.setContent(`<button id="choice" aria-haspopup="listbox" aria-expanded="true">Asian (Not Hispanic or Latino) (United States of America)</button><script>window.clicks=0;choice.onclick=()=>{window.clicks++;choice.setAttribute('aria-expanded',choice.getAttribute('aria-expanded')==='true'?'false':'true');};document.addEventListener('keydown',event=>{if(event.key==='Escape')setTimeout(()=>choice.setAttribute('aria-expanded','false'),100);});</script>`);assert.equal(await closeApplicationMenus(page),true);assert.equal(await page.evaluate(()=>window.clicks),0);assert.equal(await page.locator('#choice').getAttribute('aria-expanded'),'false');}finally{await browser.close();}
});
