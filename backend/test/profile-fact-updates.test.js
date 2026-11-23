import test from 'node:test';import assert from 'node:assert/strict';import {profileFactUpdates} from '../src/services/profileFactUpdates.js';
const run={job_url:'https://employer.test/job/1'};
test('personal facts update canonical profile values, consent remains scoped',()=>{
 assert.deepEqual(profileFactUpdates({},run,[{label:'School or University',value:'Example'},{label:'I consent to terms',value:'Yes'}],[]),{school:'Example'});
});
test('record dates are stored with binding state instead of generic reusable dates',()=>{
 const rows=[{label:'From',value:'2022'}];const p=profileFactUpdates({},run,rows,[{label:'From',fieldId:'education-1-from'}]);assert.equal(p.application_record_facts[0].bindingStatus,'unbound');assert.equal(p.application_record_facts[0].fieldId,'education-1-from');const repeated=profileFactUpdates(p,run,rows,[{label:'From',fieldId:'education-1-from'}]);assert.equal(repeated.application_record_facts.length,1);
});
