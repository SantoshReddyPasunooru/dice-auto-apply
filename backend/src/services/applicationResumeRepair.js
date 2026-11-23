// Bounded return to the resume page. Never clicks Submit or an arbitrary link.
export async function returnToResumePage(page,origin) {
  for(let step=0;step<8;step++) {
    if(new URL(page.url()).origin!==origin)throw new Error('Employer changed during resume recovery');
    const body=await page.locator('body').innerText();
    const review=await page.getByRole('button',{name:/^submit(?: application)?$/i}).filter({visible:true}).count();
    const headings=await page.getByRole('heading').allTextContents();
    if(!review && (/resume\s*\/\s*cv/i.test(body) || headings.some(heading=>/^my experience$/i.test(heading.trim()))))return true;
    const back=page.getByRole('button',{name:/^back$|^previous(?: step)?$/i}).filter({visible:true});
    if(!await back.count())await back.first().waitFor({state:'visible',timeout:3000}).catch(()=>{});
    if(await back.count()!==1)throw new Error('Could not find a unique Back button to repair the resume');
    const before=await page.getByRole('heading').allTextContents();
    await back.click({timeout:2000});
    let changed=false;
    for(let poll=0;poll<20;poll++){await page.waitForTimeout(150);if(JSON.stringify(await page.getByRole('heading').allTextContents())!==JSON.stringify(before)){changed=true;break;}}
    if(!changed)throw new Error('Back did not open the previous page during resume recovery');
  }
  throw new Error('Resume recovery reached its page limit');
}
