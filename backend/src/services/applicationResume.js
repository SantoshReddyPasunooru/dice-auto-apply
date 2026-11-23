import fs from 'node:fs';
import path from 'node:path';
import {latestPreparedJob} from '../models/jobResumePrepModel.js';
import {getDb} from '../db/database.js';
export function applicationResume(run,person){
  const optimized=latestPreparedJob(run.job_url,run.email);
  const selected=optimized?.resume_path || person.default_resume || person.resume_path;
  if(!selected || !fs.existsSync(selected))throw new Error(optimized?'The optimized resume file is missing. Regenerate it before applying.':'No readable customer resume is saved.');
  const value={path:selected,name:path.basename(selected),optimized:Boolean(optimized)};
  const d=getDb();d.exec('CREATE TABLE IF NOT EXISTS application_resume_selection(run_id INTEGER PRIMARY KEY,path TEXT,name TEXT,optimized INTEGER,verified INTEGER DEFAULT 0)');
  d.prepare('INSERT INTO application_resume_selection(run_id,path,name,optimized) VALUES (?,?,?,?) ON CONFLICT(run_id) DO UPDATE SET path=excluded.path,name=excluded.name,optimized=excluded.optimized,verified=CASE WHEN path=excluded.path THEN verified ELSE 0 END').run(run.id,value.path,value.name,value.optimized?1:0);
  return value;
}
// Check visible upload acknowledgement, never only the browser's FileList.
export async function attachApplicationResume(page,resume){
  if((await page.locator('body').innerText()).includes(resume.name) && !await page.locator('[aria-busy="true"]').count())return {found:true,verified:true};
  let files=page.locator('input[type="file"]');
  if(!await files.count()) {
    const attach=page.getByRole('button',{name:/^(upload|attach)(?: (?:resume|file|cv))?$|^select files$/i}).filter({visible:true});
    if(await attach.count()===1){const chooser=page.waitForEvent('filechooser',{timeout:4000});await attach.click();const dialog=await chooser;await dialog.setFiles(resume.path);}
    else return {found:false,verified:false};
  } else {
    const descriptions=await files.evaluateAll(nodes=>nodes.map(node=>({id:node.id,accept:node.accept,text:(node.closest('[data-automation-id*="resume"],[data-automation-id*="Resume"],[data-automation-id^="formField"],section') || node.parentElement)?.innerText || ''})));
    const matches=descriptions.map((item,index)=>({...item,index})).filter(item=>/resume|\bcv\b/i.test(item.text+' '+item.id));
    if(matches.length===1)files=files.nth(matches[0].index);else if(await files.count()!==1)throw new Error('Multiple upload fields: could not uniquely identify Resume/CV');
    await files.setInputFiles(resume.path,{timeout:5000});
  }
  for(let attempt=0;attempt<20;attempt++) {
    const state=await page.evaluate(name=>{const text=document.body.innerText;return {ack:text.includes(name),busy:!!document.querySelector('[aria-busy="true"]'),error:/upload failed|could not upload|unsupported file type/i.test(text)};},resume.name);
    if(state.error)throw new Error('The website rejected the resume upload');
    if(state.ack && !state.busy)return {found:true,verified:true};
    await page.waitForTimeout(250);
  }
  return {found:true,verified:false};
}
