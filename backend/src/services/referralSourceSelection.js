// User-authorized fallback applies only to referral-source questions.
export function isReferralSource(label){return /how.*(?:hear|learn|find).*(?:us|job|role|position|opening)|where.*(?:hear|learn|find).*(?:us|job|position)|referral source/i.test(label);}
export async function selectReferralSource(page,field){
 const control=page.locator(`[id=${JSON.stringify(field.id)}]`);
 if(await control.count()!==1)return null;
 const tokens=()=>control.evaluate(node=>[...(node.closest('[data-automation-id^="formField"]')||node.parentElement).querySelectorAll('[data-automation-id="selectedItem"],[data-automation-id="selectedValue"]')].map(item=>item.textContent.trim()).filter(Boolean));
 let selected=await tokens();if(selected.length===1)return selected[0];
 if(await control.evaluate(node=>node.tagName==='SELECT')){
  const choices=await control.locator('option').evaluateAll(nodes=>nodes.filter(node=>!node.disabled&&node.value&&!/select|choose/i.test(node.textContent)).map(node=>({value:node.value,label:node.textContent.trim()})));
  const current=await control.inputValue();const existing=choices.find(item=>item.value===current);if(existing)return existing.label;
  if(!choices.length)return null;const chosen=choices[Math.floor(Math.random()*choices.length)];
  await control.selectOption(chosen.value);return chosen.label;
 }
 // Discard old search text from prior saved-answer strategies. Never type a source name.
 if(await control.evaluate(node=>node.tagName==='INPUT'&&!node.readOnly))await control.fill('',{timeout:2500});
 await page.keyboard.press('Escape');
 await control.click({timeout:2500});
 const seen=new Set();
 for(let depth=0;depth<8;depth++){
  await page.waitForTimeout(250);selected=await tokens();if(selected.length===1){await page.keyboard.press('Escape');return selected[0];}
  const controlled=await control.getAttribute('aria-controls');
  const target=controlled?page.locator(`[id=${JSON.stringify(controlled)}]`).filter({visible:true}):null;
  const lists=target && await target.count()===1?target:page.getByRole('listbox').filter({visible:true}).filter({has:page.getByRole('option')}).filter({hasNot:page.locator('[data-automation-id="selectedItem"]')});
  if(await lists.count()!==1)break;
  const options=lists.getByRole('option').filter({visible:true});
  const names=await options.allTextContents();
  const choices=names.map((label,index)=>({label:label.trim(),index})).filter(item=>item.label&&!/^(back|previous|select one|search)$/i.test(item.label)&&!seen.has(item.label));
  if(!choices.length)break;
  const choice=choices[Math.floor(Math.random()*choices.length)];seen.add(choice.label);await options.nth(choice.index).click({timeout:2500});
 }
 await page.keyboard.press('Escape');selected=await tokens();return selected.length===1?selected[0]:null;
}
