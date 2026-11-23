export async function selectApplicationDate(page,field,iso){
  const parts=/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);if(!parts)throw new Error('Date must be YYYY-MM-DD');
  const [,year,month,day]=parts;
  const control=field.id?page.locator(`[id=${JSON.stringify(field.id)}]`):page.getByLabel(field.label,{exact:true});
  if(await control.count()!==1)throw new Error('Date control is ambiguous');
  const container=control.locator('xpath=ancestor::*[self::fieldset or starts-with(@data-automation-id,"formField")][1]');
  const scope=await container.count()===1?container:control.locator('..');
  const calendar=scope.getByRole('button',{name:/calendar|date picker|select date|choose date/i});
  if(await calendar.count()!==1)throw new Error('A unique calendar opener was not found');
  if(!await page.locator('[data-automation-id="datePicker"]:visible').count())await calendar.click({timeout:2000});
  const target=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${iso}T12:00:00Z`));
  let panel=page.getByRole('dialog').filter({visible:true});if(await panel.count()!==1)panel=page.locator('[data-automation-id="datePicker"],[data-automation-id="calendar"]').filter({visible:true});
  if(await panel.count()!==1)throw new Error('Calendar panel could not be identified');
  if(!(await panel.innerText()).includes(target))throw new Error('Calendar is showing a different month; refusing to choose a duplicate day');
  const exact=new RegExp(`^${Number(day)}$`);
  let date=panel.locator('[data-automation-id="datePickerDay"],[data-automation-id="datePickerSelectedToday"]').filter({hasText:exact,visible:true});
  if(!await date.count())date=panel.getByRole('button',{name:exact}).filter({visible:true});
  if(!await date.count())date=panel.getByRole('gridcell',{name:exact}).filter({visible:true});
  if(await date.count()!==1)throw new Error('Calendar day is ambiguous');
  await date.click({timeout:2000});await control.press('Tab').catch(()=>{});
  const partsRead=await control.locator('input').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.getAttribute('aria-label')?.toLowerCase(),node.value])));
  const actual=partsRead.year?`${partsRead.year}-${String(partsRead.month).padStart(2,'0')}-${String(partsRead.day).padStart(2,'0')}`:await control.inputValue().catch(()=>scope.innerText());
  if(await scope.locator('[aria-invalid="true"],[data-automation-id="errorMessage"]').filter({visible:true}).count())return {verified:false,value:actual};
  return {verified:actual.includes(iso) || new RegExp(`${Number(month)}\\s*/\\s*${Number(day)}\\s*/\\s*${year}`).test(actual),value:actual};
}
