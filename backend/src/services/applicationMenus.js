export async function closeApplicationMenus(page){
 const open=page.locator('button[aria-haspopup="listbox"][aria-expanded="true"],[role="combobox"][aria-expanded="true"]').filter({visible:true});
 for(let attempt=0;attempt<3;attempt++) {
   if(!await open.count())return true;
   await page.keyboard.press('Escape');
   await page.waitForTimeout(180); // Give controlled dropdown state time to commit before a fallback click.
   if(await open.count()){await open.first().click({timeout:2000});await page.waitForTimeout(180);}
 }
 return await open.count()===0;
}
