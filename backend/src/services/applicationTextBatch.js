// Browser-side batches remain sequential. No simultaneous mutations of a page.
export async function fillApplicationTextBatch(page,fields,{origin,pageKey}={}){
 const signature=async()=>JSON.stringify([new URL(page.url()).pathname,await page.getByRole('heading').allTextContents(),await page.locator('[aria-current="step"],[data-automation-id="progressBarActiveStep"]').allTextContents()]);
 const shape=()=>page.locator('input,select,textarea').evaluateAll(nodes=>JSON.stringify(nodes.map(node=>[node.id,node.type,node.disabled,node.getAttribute('aria-label'),node.labels?.[0]?.textContent])));
 const initialShape=await shape();
 const filled=[],unresolved=[];
 for(const field of fields){
  if(new URL(page.url()).origin!==origin || await signature()!==pageKey || await shape()!==initialShape)return {filled,unresolved,rescan:true};
  const control=page.locator(`[id=${JSON.stringify(field.id)}]`).filter({visible:true});
  if(await control.count()!==1){unresolved.push({label:field.label,reason:'Text batch target changed'});continue;}
  const safe=await control.evaluate(node=>['text','email','tel','url'].includes(node.type)&&!node.readOnly&&!node.disabled&&!node.getAttribute('role')&&!node.getAttribute('aria-haspopup')&&!node.closest('[data-automation-id^="formField"]')?.querySelector('[data-automation-id="selectedItemList"]'));
  if(!safe){unresolved.push({label:field.label,reason:'Text batch control requires an individual adapter'});continue;}
  try{await control.fill(String(field.value),{timeout:2000});await control.press('Tab',{timeout:1000});filled.push(field.label);}catch{unresolved.push({label:field.label,reason:'Text batch write was not accepted'});}
 }
 return {filled,unresolved,rescan:false};
}
export function independentTextFields(answers){
 const seen=new Set();return answers.filter(field=>{
  if(field.batchAttempted || !field.id || seen.has(field.id) || !['text','email','tel','url'].includes(field.type) || /country|state|preferred|date|from|^to\b|school|university|degree|skills|consent|password/i.test(field.label))return false;
  seen.add(field.id);return true;
 }).slice(0,4);
}
