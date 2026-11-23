// Browser-side inspection reads the full document, not just screenshot-visible fields.
export async function inspectCustomerFields(page) {
  return page.locator('input,select,textarea,button[aria-haspopup="listbox"],[role="combobox"],[data-automation-id="dateInputWrapper"]').evaluateAll((nodes) => nodes.filter((node) => {
    const style = getComputedStyle(node);
    if(node.matches('[data-automation-id="dateInputWrapper"] input'))return false;
    return (!node.disabled || /-disabilityStatus$/.test(node.id)) && !['hidden','password'].includes(node.type) && (node.type!=='submit'||node.getAttribute('aria-haspopup')==='listbox'||node.getAttribute('role')==='combobox') && !(node.type==='button' && node.getAttribute('aria-haspopup')!=='listbox' && node.getAttribute('role')!=='combobox') && (node.type==='file' || style.display !== 'none' && style.visibility !== 'hidden' && node.getClientRects().length > 0);
  }).map((node) => {
    if(node.getAttribute('data-automation-id')==='dateInputWrapper') {
      const section=node.closest('[data-automation-id^="formField"]') || node.parentElement.parentElement;
      return {id:node.id,label:(section.querySelector('label')?.innerText || 'Date').replace(/\*/g,'').trim(),type:'calendar-date',today:/dateSignedOn/i.test(node.id) || /today.s date/i.test(section.innerText),required:true};
    }
    if(node.type==='checkbox' && /-disabilityStatus$/.test(node.id)) {
      const choices=[...document.querySelectorAll('input[id$="-disabilityStatus"]')];
      return {label:'Disability status',type:'exclusive-choice',radioName:'disabilityStatus',radioChoices:choices.map(item=>({id:item.id,label:item.labels?.[0]?.innerText?.trim() || item.closest('label')?.innerText?.trim()})),options:choices.map(item=>item.labels?.[0]?.innerText?.trim() || item.closest('label')?.innerText?.trim()).filter(Boolean),required:true};
    }
    const container=node.closest('fieldset,[data-automation-id^="formField"],[role="group"]');
    const legend=container?.querySelector(':scope > legend,[data-automation-id="formLabel"]')?.innerText || '';
    const specific=value=>value && !/^(?:select(?: one)?|choose(?: one)?|required|select one required|choose an option)\s*\*?$/i.test(value.trim());
    const linked=(node.getAttribute('aria-labelledby') || '').split(/\s+/).map(id=>document.getElementById(id)?.innerText || '').join(' ');
    const candidates=[node.labels?.[0]?.innerText,linked,legend,node.getAttribute('aria-label')];
    let rawLabel=candidates.find(specific) || '';
    // Workday questionnaire legends may include an explanatory paragraph before the question.
    if(rawLabel===legend) rawLabel=rawLabel.split(/\n\s*\n/).map(part=>part.trim()).filter(Boolean).at(-1) || rawLabel;
    let label=rawLabel.replace(/\*/g,'').replace(/\s+/g,' ').trim();
    if (node.type === 'file' && !label && /resume/i.test(node.closest('[data-automation-id^="formField"]')?.innerText || '')) label = 'Resume/CV';
    if (node.type === 'radio') {
      const group=node.closest('fieldset,[role="radiogroup"],[role="group"],[data-automation-id^="formField"]');
      const title=group?.querySelector('legend,[data-automation-id="formLabel"]')?.innerText || group?.getAttribute('aria-label') || document.getElementById(group?.getAttribute('aria-labelledby'))?.innerText;
      if (!title) return null;
      return {label:title.replace(/\*/g,'').trim(),type:'radio-group',radioName:node.name,radioChoices:[...group.querySelectorAll('input[type="radio"]')].map(item=>({id:item.id,label:item.labels?.[0]?.innerText?.trim()})),required:node.required || group?.getAttribute('aria-required')==='true' || /\*/.test(group?.querySelector('legend,[data-automation-id="formLabel"]')?.innerText || ''),options:[...group.querySelectorAll('input[type="radio"]')].map((item)=>item.labels?.[0]?.innerText?.trim()).filter(Boolean)};
    }
    return { label:/preferredName/i.test(node.id)?'Preferred '+label:label, id:node.id, isButton:node.tagName==='BUTTON', expanded:node.getAttribute('aria-expanded')==='true', invalid:node.getAttribute('aria-invalid')==='true', selectedValues:[...(container||node.parentElement).querySelectorAll('[data-automation-id="selectedItem"],[data-automation-id="selectedValue"]')].map(item=>item.textContent.trim()).filter(Boolean), currentChecked:node.type==='checkbox' && node.checked, existingValue:node.tagName==='BUTTON'?node.innerText:(node.value || ''), required:node.required || node.getAttribute('aria-required')==='true' || /\*/.test(rawLabel), type:node.tagName==='SELECT'?'select-one':(node.tagName==='BUTTON'||node.getAttribute('role')==='combobox'||node.getAttribute('aria-haspopup')==='listbox'||Boolean(node.closest('[data-automation-id^="formField"]')?.querySelector('[data-automation-id="selectedItemList"]')))?'custom-select':node.type, options:node.type==='checkbox'?['Yes','No']:node.tagName==='SELECT'?[...node.options].map((option)=>option.text.trim()).filter(value=>value && !/^(select one|choose one|choose an option)$/i.test(value)):[] };
  }).filter((field,index,all)=>field?.label && all.findIndex((other)=>['radio-group','exclusive-choice'].includes(field.type) ? other?.type===field.type && other.radioName===field.radioName && other.label===field.label : other?.id && other.id===field.id)===index || field?.label && !['radio-group','exclusive-choice'].includes(field.type) && !field.id));
}
export async function fillCustomerFields(page, answers) {
  const filled = [], unresolved = [], attempts = [];
  const normalized = value => { const text=String(value).trim().replace(/\s+/g,' ').toLowerCase();return /^(us|usa|u\.s\.|united states(?: of america)?)$/.test(text)?'united states':text; };
  const booleanValue = value => /^(yes|true)$/i.test(value) ? true : /^(no|false)$/i.test(value) ? false : null;
  const labelValue = value => booleanValue(value)===null ? value : booleanValue(value) ? 'Yes' : 'No';
  async function retry(label, strategies, verify) {
    for(const [strategy,action] of strategies) {
      try { await action(); if(await verify()) { attempts.push({label,strategy,result:'verified'}); return true; } }
      catch { /* reacquire through the locator on the next strategy */ }
      attempts.push({label,strategy,result:'not verified'});
    }
    return false;
  }
  for (const { label, value: rawValue, type, id, radioName, radioChoices } of answers) {
    const value=String(rawValue);
    if (['radio-group','exclusive-choice'].includes(type)) {
      const group=page.getByRole('group',{name:label,exact:true}).or(page.getByRole('radiogroup',{name:label,exact:true}));
      const choice=radioChoices?.filter(item=>item.id && item.label?.trim().toLowerCase()===labelValue(value).trim().toLowerCase());
      const option=choice?.length===1 ? page.locator(`[id=${JSON.stringify(choice[0].id)}]`) : radioName ? page.locator('input[type="radio"]').filter({visible:true}).and(page.locator(`[name=${JSON.stringify(radioName)}]`)).and(page.getByRole('radio',{name:labelValue(value),exact:true})) : group.getByRole('radio',{name:labelValue(value),exact:true});
      if(await option.count()!==1) {unresolved.push({label,reason:'Radio option is ambiguous'});continue;}
      const success=await retry(label,[...(type==='exclusive-choice' ? [['exclusive-choice',async()=>{if(await option.isChecked())return;for(const item of radioChoices || []){const other=page.locator(`[id=${JSON.stringify(item.id)}]`);if(await other.count()===1 && await other.isChecked())await other.uncheck({timeout:2000});}await option.check({timeout:2000});}]] : []),['radio-check',()=>option.check({timeout:2000})],['radio-click',()=>option.click({timeout:2000})]],()=>option.isChecked());
      if(success)filled.push(label);else unresolved.push({label,reason:'Radio check and click were both unverified'});
      continue;
    }
    const escaped=label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const field = id ? (type==='file' ? page.locator(`[id=${JSON.stringify(id)}]`) : page.locator(`[id=${JSON.stringify(id)}]`).filter({visible:true})) : page.getByLabel(new RegExp('^'+escaped+'\\s*\\*?\\s*$','i')).filter({visible:true});
    if (await field.count() !== 1) { unresolved.push({ label, reason: 'Field is ambiguous or changed' }); continue; }
    try {
      if (type === 'file') {
        await field.setInputFiles(value,{timeout:5000});
        if (!await field.evaluate(node=>node.files?.length>0)) throw new Error('Resume not attached');
      } else if (['checkbox','radio'].includes(type)) {
        if (!/^(yes|no|true|false)$/i.test(value)) { unresolved.push({label,reason:'A confirmed Yes/No answer is required'}); continue; }
        const want=booleanValue(value);
        const success=await retry(label,[['set-checked',()=>field.setChecked(want,{timeout:2000})],['checkbox-click',async()=>{if(await field.isChecked()!==want)await field.click({timeout:2000});}]],async()=>await field.isChecked()===want);
        if(!success)throw new Error('Checkbox strategies unverified');
      } else if (type === 'select-one') {
        const labels=await field.locator('option').allTextContents();
        const matching=labels.filter(label=>normalized(label)===normalized(labelValue(value)));
        if(matching.length!==1) throw new Error('No unique option');
        await field.selectOption({ label: matching[0] }, { timeout: 2000 });
        if ((await field.locator('option:checked').innerText()).trim().toLowerCase() !== matching[0].trim().toLowerCase()) throw new Error('Option did not stay selected');
      } else {
        // Custom autocomplete controls need explicit option verification, never a guessed Enter.
        if (type === 'custom-select' || await field.getAttribute('readonly') !== null && await field.getAttribute('readonly') !== undefined || await field.getAttribute('role') === 'combobox' || await field.getAttribute('aria-haspopup') === 'listbox') {
          const buttonControl=await field.evaluate(node=>node.tagName==='BUTTON');
          const displayed=buttonControl ? await field.innerText() : '';
          if(buttonControl && normalized(displayed)===normalized(value)) {
            if(await field.getAttribute('aria-expanded')==='true') {await field.click({timeout:2000});await page.waitForTimeout?.(150);}
            attempts.push({label,strategy:'verify-existing-selection',result:'verified'});filled.push(label);continue;
          }
          let selected=false;
          const exact = new RegExp('^'+value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$','i');
          for(const strategy of ['open-list','search-list']) {
            try {
              if(await field.getAttribute('aria-expanded')!=='true') await field.click({timeout:2000});
              if(strategy==='search-list') {
                const editable=await field.evaluate(node=>node.tagName==='INPUT'&&!node.readOnly);
                if(!editable) continue;
                await field.fill(value,{timeout:2000});
              }
              const controlled=await field.getAttribute('aria-controls');
              const list=(controlled ? page.locator(`[id=${JSON.stringify(controlled)}]`) : page.getByRole('listbox')).filter({visible:true}).and(page.locator(':not([data-automation-id="selectedItemList"])')).filter({hasNot:page.locator('[data-automation-id="selectedItem"]')});
              if(await list.count()!==1){await page.keyboard.press('Escape');continue;}
              const scope=list;
              const allOptions=scope.getByRole('option').filter({visible:true});
              const names=await allOptions.allTextContents();
              const compatible=names.filter(name=>normalized(name)===normalized(value));
              const option=scope.getByRole('option',{name:compatible.length===1 ? compatible[0] : exact,exact:compatible.length===1}).filter({visible:true});
              await option.first().waitFor({state:'visible',timeout:1500}).catch(()=>{});
              if(await option.count()!==1) {
                // Virtualized lists render more choices as their own scroll container moves.
                for(let scroll=0;scroll<6 && await option.count()!==1;scroll++) {
                  const lists=list;
                  if(await lists.count()!==1)break;
                  const moved=await lists.evaluate(node=>{const before=node.scrollTop;node.scrollTop+=Math.max(120,node.clientHeight*0.8);return node.scrollTop!==before;});
                  if(!moved)break;
                  await page.waitForTimeout(150);
                }
              }
              if(await option.count()!==1) { await page.keyboard.press('Escape'); continue; }
              await option.scrollIntoViewIfNeeded({timeout:1500});
              await option.click({timeout:2000});
              const actual=await field.inputValue().catch(()=>field.innerText());
              const tokens=await field.evaluate(node=>[...(node.closest('[data-automation-id^="formField"]')||node.parentElement).querySelectorAll('[data-automation-id="selectedItem"],[aria-selected="true"]')].map(item=>item.textContent.trim()));
              selected=(buttonControl && normalized(actual)===normalized(value))||tokens.some(token=>normalized(token)===normalized(value));
              attempts.push({label,strategy,result:selected?'verified':'not verified'});
              if(selected) break;
            } catch { attempts.push({label,strategy,result:'failed'}); }
          }
          if(await field.getAttribute('aria-expanded')==='true') { await page.keyboard.press('Escape'); await page.waitForTimeout?.(180); if(await field.getAttribute('aria-expanded')==='true') {await field.click({timeout:2000});await page.waitForTimeout?.(150);} }
          if(!selected){unresolved.push({label,reason:'Dropdown open/select and search/select could not verify a unique matching saved option'});continue;}
          filled.push(label);continue;
        }
        const success=await retry(label,[['text-fill',()=>field.fill(value,{timeout:2000})],['keyboard-input',async()=>{await field.click({timeout:2000});await field.press('ControlOrMeta+A');await field.pressSequentially(value,{timeout:3000});await field.press('Tab');}]],async()=>normalized(await field.inputValue())===normalized(value));
        if(!success)throw new Error('Text strategies unverified');
      }
      filled.push(label);
    } catch { unresolved.push({label,reason:'The website rejected the saved value or needs a different control strategy'}); }
  }
  return { filled, unresolved, attempts };
}
