// Browser-side: wait for the hydrated selected job, then open its application.
export async function signedInApplicationEntry(page,jobUrl,email){
 const expected=new URL(jobUrl);
 const canonical=pathname=>pathname.replace(/^\/[a-z]{2}-[a-z]{2}\//i,'/').replace(/\/$/,'');
 const sameJob=()=>new URL(page.url()).origin===expected.origin && canonical(new URL(page.url()).pathname)===canonical(expected.pathname);
 if(!sameJob())await page.goto(jobUrl,{waitUntil:'domcontentloaded',timeout:12000});
 for(let attempt=0;attempt<20;attempt++){
  if(!sameJob())return {ready:false,reason:'The employer redirected away from the selected job.'};
  const body=(await page.locator('body').innerText()).toLowerCase();
  if(/job.*no longer available|job.*not found|the page you are looking for doesn.t exist/.test(body))return {ready:false,reason:'The selected job is unavailable.'};
  const identity=page.getByText(email,{exact:true}).filter({visible:true});
  const apply=page.getByRole('button',{name:/^apply$|^apply now$/i}).or(page.getByRole('link',{name:/^apply$|^apply now$/i})).filter({visible:true});
  if(await identity.count()>0 && await apply.count()===1){
   await apply.click({timeout:3000});
   for(let check=0;check<20;check++){
    if(new URL(page.url()).origin!==expected.origin)return {ready:false,reason:'Application opened outside the selected employer.'};
    const manual=page.getByRole('button',{name:/^apply manually$/i}).or(page.getByRole('link',{name:/^apply manually$/i})).filter({visible:true});
    if(await manual.count()===1)return {ready:true,opened:true,next:'apply_manually'};
    if(/\/apply(?:\/|$)/.test(new URL(page.url()).pathname))return {ready:true,opened:true,next:'inspect_application'};
    await page.waitForTimeout(250);
   }
   return {ready:false,reason:'Apply was clicked once, but the application route did not appear.'};
  }
  await page.waitForTimeout(250);
 }
 return {ready:false,reason:'The selected job did not expose both the customer identity and a unique Apply control after loading.'};
}
