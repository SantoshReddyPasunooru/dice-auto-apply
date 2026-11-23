import test from 'node:test';
import assert from 'node:assert/strict';
import { fillCustomerFields } from '../src/services/currentPageFill.js';
test('fills and verifies a unique contact field; leaves ambiguous fields unresolved', async () => {
  let value='';
  const page={getByLabel:(label)=>({filter(){return this;},count:async()=>label.test('First Name')?1:2,getAttribute:async()=>null,fill:async(text)=>{value=text;},inputValue:async()=>value})};
  const result=await fillCustomerFields(page,[{label:'First Name',type:'text',value:'Santo'},{label:'Start date',type:'text',value:'2024'}]);
  assert.deepEqual(result.filled,['First Name']);
  assert.equal(result.unresolved[0].label,'Start date');
});
test('does not guess options for custom dropdowns', async () => {
  const page={getByLabel:()=>({filter(){return this;},count:async()=>1,getAttribute:async()=>'combobox',evaluate:async()=>false,click:async()=>{}}),getByRole:()=>({count:async()=>0}),keyboard:{press:async()=>{}}};
  const result=await fillCustomerFields(page,[{label:'School',type:'text',value:'Saved school'}]);
  assert.equal(result.filled.length,0);
  assert.match(result.unresolved[0].reason,/matching saved option/);
});
test('radio choices are filled under their actual question rather than standalone Yes/No fields', async () => {
  let selected=false;
  const option={count:async()=>1,check:async()=>{selected=true;},isChecked:async()=>selected};
  const group={or(){return this;},getByRole:()=>option};
  const result=await fillCustomerFields({getByRole:()=>group},[{label:'Have you worked for CVS?',type:'radio-group',value:'No'}]);
  assert.deepEqual(result.filled,['Have you worked for CVS?']);
});
test('stable field id avoids required-marker label mismatch', async () => {
  let value='';
  const field={filter(){return this;},count:async()=>1,getAttribute:async()=>null,fill:async(text)=>{value=text;},inputValue:async()=>value};
  const page={locator:(selector)=>{assert.match(selector,/firstName/);return field;},getByLabel:()=>{throw new Error('Should use the inspected id');}};
  const result=await fillCustomerFields(page,[{id:'firstName',label:'First Name',type:'text',value:'Santo'}]);
  assert.deepEqual(result.filled,['First Name']);
});

test('text field falls back to keyboard input when fill does not stick',async()=>{
 let value='';const field={filter(){return this;},count:async()=>1,getAttribute:async()=>null,fill:async()=>{},inputValue:async()=>value,click:async()=>{},press:async()=>{},pressSequentially:async(text)=>{value=text;}};
 const result=await fillCustomerFields({getByLabel:()=>field},[{label:'City',type:'text',value:'Austin'}]);
 assert.deepEqual(result.filled,['City']);assert.ok(result.attempts.some(item=>item.strategy==='keyboard-input'&&item.result==='verified'));
});
test('checkbox false stays false and click fallback verifies it',async()=>{
 let checked=true;const field={filter(){return this;},count:async()=>1,setChecked:async()=>{throw new Error('Not supported');},isChecked:async()=>checked,click:async()=>{checked=false;}};
 const result=await fillCustomerFields({getByLabel:()=>field},[{label:'Example preference',type:'checkbox',value:'False'}]);
 assert.deepEqual(result.filled,['Example preference']);assert.equal(checked,false);
});
test('native country dropdown selects the equivalent full US label and verifies it',async()=>{
 let selected='';const options={allTextContents:async()=>['United Kingdom','United States of America'],innerText:async()=>selected};
 const field={filter(){return this;},count:async()=>1,locator:()=>options,selectOption:async({label})=>{selected=label;}};
 const result=await fillCustomerFields({getByLabel:()=>field},[{label:'Country',type:'select-one',value:'United States'}]);
 assert.deepEqual(result.filled,['Country']);assert.equal(selected,'United States of America');
});

test('already selected country button is verified and closed without selecting again',async()=>{
 let expanded=true;let clicks=0;
 const field={filter(){return this;},count:async()=>1,getAttribute:async(name)=>name==='role'?'combobox':name==='aria-expanded'?String(expanded):null,evaluate:async()=>true,innerText:async()=>'United States of America',click:async()=>{clicks++;expanded=false;}};
 const result=await fillCustomerFields({getByLabel:()=>field},[{label:'Country',type:'custom-select',value:'United States'}]);
 assert.deepEqual(result.filled,['Country']);assert.equal(expanded,false);assert.equal(clicks,1);
});
