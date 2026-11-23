// Browser-side observation is read-only and excludes all password/code fields.
export async function observeDecisionPage(page,expectedOrigin,capture=true,expectedEmail){
 if(new URL(page.url()).origin!==expectedOrigin)throw new Error('Decision target is not the selected employer page');
 const expectedEmailVisible=!!expectedEmail && await page.locator('header').getByText(expectedEmail,{exact:true}).filter({visible:true}).count()>0;
 const header=await page.locator('header').allTextContents();
 const emails=header.join(' ').toLowerCase().match(/[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g)||[];
 if(expectedEmail && !expectedEmailVisible && emails.length && !emails.includes(expectedEmail.toLowerCase()))throw new Error('Employer account identity does not match the selected customer');
 const headings=await page.getByRole('heading').allTextContents();
 const progress=await page.locator('[aria-current="step"],[data-automation-id="progressBarActiveStep"]').allTextContents();
 const controls=await page.locator('input:not([type="password"]):not([type="hidden"]),select,textarea,button,[role="combobox"]').evaluateAll(nodes=>nodes.filter(node=>{
  const label=node.getAttribute('aria-label')||node.labels?.[0]?.innerText||'';return !/password|verification code|one.time|security code|otp/i.test(label+' '+node.name+' '+node.id);
 }).map(node=>{const rect=node.getBoundingClientRect();return {id:node.id,type:node.getAttribute('role')||node.type||node.tagName.toLowerCase(),label:(node.labels?.[0]?.innerText||node.getAttribute('aria-label')||node.innerText||'').trim(),accepted:node.tagName==='SELECT'?node.selectedOptions[0]?.text:node.tagName==='BUTTON'?node.innerText:node.type==='checkbox'||node.type==='radio'?Boolean(node.checked):node.value,disabled:node.disabled,invalid:node.getAttribute('aria-invalid')==='true',expanded:node.getAttribute('aria-expanded'),options:node.tagName==='SELECT'?[...node.options].map(option=>option.text):undefined,rect:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}};}).filter(control=>control.label||control.id));
 const buttons=await page.getByRole('button').or(page.getByRole('link')).filter({visible:true}).allTextContents();
 const errors=await page.locator('[aria-invalid="true"],[role="alert"],[data-automation-id="errorMessage"]').filter({visible:true}).allTextContents();
 const auth={passwordFields:await page.locator('input[type="password"]:visible').count(),verification:/verify your account|verify your email|resend account verification/i.test(await page.locator('body').innerText()),security:/captcha|security challenge|access denied/i.test(await page.locator('body').innerText())};
 const image=capture?await page.screenshot({type:'png',scale:'css',animations:'disabled',mask:[page.locator('input,textarea,[contenteditable="true"]')],timeout:5000}):null;
 return {identity:{expectedEmailVisible:expectedEmailVisible || (!!expectedEmail && emails.includes(expectedEmail.toLowerCase())),visibleAccountEmails:emails},url:page.url(),pageKey:JSON.stringify([new URL(page.url()).pathname,headings,progress]),headings,progress,controls,buttons,errors,auth,image:image?.toString('base64'),observedAt:Date.now()};
}
