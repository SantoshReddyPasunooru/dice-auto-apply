export async function readQuestionOptions(page, field) {
  if(!field.id || field.type!=='custom-select')return [];
  const control=page.locator(`[id=${JSON.stringify(field.id)}]`);
  if(await control.count()!==1)return [];
  try {
    await control.click({timeout:2000});
    const id=await control.getAttribute('aria-controls') || await control.getAttribute('aria-owns');
    const list=(id?page.locator(`[id=${JSON.stringify(id)}]`):page.getByRole('listbox')).filter({visible:true}).and(page.locator(':not([data-automation-id="selectedItemList"])')).filter({hasNot:page.locator('[data-automation-id="selectedItem"]')});
    if(await list.count()!==1)return [];
    const found=new Set();
    for(let scan=0;scan<12;scan++){
      for(const text of await list.getByRole('option').allTextContents()){const value=text.trim();if(value && !/^(select one|choose one|choose an option)$/i.test(value))found.add(value);}
      const moved=await list.evaluate(node=>{const target=[node,...node.querySelectorAll('*')].find(item=>item.scrollHeight>item.clientHeight+2 && item.clientHeight>0);if(!target)return false;const before=target.scrollTop;target.scrollTop+=Math.max(120,target.clientHeight*.8);return target.scrollTop!==before;});
      if(!moved)break;await page.waitForTimeout(120);
    }
    await list.evaluate(node=>{for(const item of [node,...node.querySelectorAll('*')])if(item.scrollTop)item.scrollTop=0;});
    return [...found];
  } finally {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(180);
    if(await control.getAttribute('aria-expanded')==='true'){await control.click({timeout:2000});await page.waitForTimeout(180);}
  }
}
