// Executed independently after the writer has finished. Never types or clicks.
export async function verifyApplicationPage(page, intended = []) {
  const normalize = value => {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    return /^(us|usa|u\.s\.|united states(?: of america)?)$/.test(text) ? 'united states' : text;
  };
  const fields = await page.locator('input,select,textarea,button[aria-haspopup="listbox"],[role="combobox"]').evaluateAll(nodes => nodes.filter(node => {
    const style = getComputedStyle(node);
    if(node.closest('[data-automation-id="dateInputWrapper"]'))return false;
    // Confirmed live: Workday's custom-select widgets add a cosmetic "clear selection"
    // button right next to the value display once something is picked -- it has no
    // listbox/combobox role, but can inherit the SAME computed label as the real control
    // (same aria-labelledby/legend), so without this exclusion (inspectCustomerFields
    // already has it) a field that filled correctly gets a SECOND match here and fails
    // verification with "could not uniquely identify this field" -- a false failure for
    // an answer that actually went in fine.
    return (!node.disabled || /-disabilityStatus$/.test(node.id)) && !['hidden', 'password'].includes(node.type) && (node.type!=='submit'||node.getAttribute('aria-haspopup')==='listbox'||node.getAttribute('role')==='combobox') && !(node.type==='button' && node.getAttribute('aria-haspopup')!=='listbox' && node.getAttribute('role')!=='combobox') && (node.type==='file' || style.display !== 'none' && style.visibility !== 'hidden' && node.getClientRects().length);
  }).map(node => {
    const container = node.closest('[data-automation-id^="formField"],fieldset,[role="radiogroup"]') || node.parentElement;
    const legend=container.querySelector(':scope > legend,[data-automation-id="formLabel"]')?.innerText || '';
    const linked=(node.getAttribute('aria-labelledby') || '').split(/\s+/).map(id=>document.getElementById(id)?.innerText || '').join(' ');
    const specific=value=>value && !/^(select one(?: required)?|choose one|required)\s*\*?$/i.test(value.trim());
    let rawLabel=[node.labels?.[0]?.innerText,linked,legend,node.getAttribute('aria-label')].find(specific) || '';
    if(rawLabel===legend)rawLabel=rawLabel.split(/\n\s*\n/).map(part=>part.trim()).filter(Boolean).at(-1) || rawLabel;
    const label=rawLabel.replace(/\*/g,'').replace(/\s+/g,' ').trim();
    const custom = node.getAttribute('role') === 'combobox' || node.getAttribute('aria-haspopup') === 'listbox' || Boolean(container.querySelector('[data-automation-id="selectedItemList"]'));
    const tokens = [...container.querySelectorAll('[data-automation-id="selectedItem"],[data-automation-id="selectedValue"],[data-automation-id="selectedItemList"]')].map(item => item.textContent.trim());
    return { id: node.id, label, type: node.type, custom,
      required: node.required || node.getAttribute('aria-required') === 'true' || /\*/.test(legend),
      invalid: node.getAttribute('aria-invalid') === 'true',
      value: node.tagName === 'SELECT' ? node.selectedOptions[0]?.text : node.tagName === 'BUTTON' ? node.innerText : node.value,
      checked: node.checked, name: node.name, tokens,
      button: node.tagName === 'BUTTON', files: [...(node.files || [])].map(file => file.name),
      expanded: node.getAttribute('aria-expanded') === 'true' };
  }));
  const issues = [], verified = [];
  for (const answer of intended) {
    if(answer.type==='calendar-date') {
      const control=page.locator(`[id=${JSON.stringify(answer.id)}]`);
      const parts=await control.locator('input').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.getAttribute('aria-label')?.toLowerCase(),node.value])));
      const actual=`${parts.year}-${String(parts.month).padStart(2,'0')}-${String(parts.day).padStart(2,'0')}`;
      const invalid=await control.locator('[aria-invalid="true"]').count();
      if(actual===answer.value && !invalid)verified.push(answer.label);else issues.push({label:answer.label,reason:'Calendar date has not been accepted'});
      continue;
    }
    let matches;
    if (['radio-group','exclusive-choice'].includes(answer.type)) {
      const chosen = answer.radioChoices?.filter(choice => normalize(choice.label) === normalize(/^(true|yes)$/i.test(String(answer.value)) ? 'Yes' : /^(false|no)$/i.test(String(answer.value)) ? 'No' : answer.value));
      matches = chosen?.length === 1 && chosen[0].id ? fields.filter(field => field.id === chosen[0].id) : [];
    } else matches = fields.filter(field => answer.id ? field.id === answer.id : field.label === answer.label);
    if (matches.length !== 1) { issues.push({ label: answer.label, reason: 'Independent check could not uniquely identify this field' }); continue; }
    const field = matches[0], wanted = normalize(answer.value);
    let accepted;
    if (['radio-group','exclusive-choice'].includes(answer.type)) accepted = field.checked === true && (answer.type!=='exclusive-choice' || fields.filter(other=>/-disabilityStatus$/.test(other.id) && other.checked).length===1);
    else if (['checkbox', 'radio'].includes(answer.type)) accepted = /^(yes|true|no|false)$/.test(wanted) && field.checked === /^(yes|true)$/.test(wanted);
    else if (answer.type === 'file') accepted = field.files.includes(String(answer.value).split(/[\\/]/).at(-1));
    else if (field.custom) accepted = !field.expanded && (field.tokens.some(token => normalize(token) === wanted) || field.button && normalize(field.value) === wanted);
    else accepted = normalize(field.value) === wanted;
    if(!accepted && field.custom && /(?:country.*phone.*code|calling code|dialing code)/i.test(answer.label) && /^\+\d{1,4}$/.test(String(answer.value).trim()))accepted=!field.expanded && field.tokens.some(token=>String(token).trim().endsWith('('+String(answer.value).trim()+')'));
    if (!accepted || field.invalid) issues.push({label:answer.label,reason:field.custom ? 'No accepted dropdown selection confirmed independently' : 'Accepted value does not match the intended answer'});
    else verified.push(answer.label);
  }
  // Browser validation is evidence, even for newly revealed fields absent in the original scan.
  for (const field of fields) {
    if (field.invalid) issues.push({label:field.label || field.id,reason:'The website marks this field invalid'});
    if (field.required && !['checkbox','radio','button'].includes(field.type) && (!String(field.value || '').trim() || /^(select one|choose one|select|choose an option)$/i.test(String(field.value).trim())) && !field.files.length && !field.tokens.length) issues.push({label:field.label || field.id,reason:'A required field has no accepted value'});
    if (field.required && field.type === 'checkbox' && !/-disabilityStatus$/.test(field.id) && !field.checked) issues.push({label:field.label || field.id,reason:'Required confirmation is unchecked'});
    if (field.required && field.type === 'radio' && !fields.some(other => other.type === 'radio' && other.name === field.name && other.checked)) issues.push({label:field.label || field.id,reason:'Required radio group is unanswered'});
  }
  return { ok: issues.length === 0, issues, verified };
}

export function transitionVerified(before, after) {
  return Boolean(after && (after.review || after.signature && before.signature !== after.signature) && !after.errors);
}
