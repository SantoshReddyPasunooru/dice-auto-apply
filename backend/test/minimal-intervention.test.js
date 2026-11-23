import test from 'node:test';import assert from 'node:assert/strict';
import {decisionFingerprint} from '../src/services/applicationDecisionService.js';
import {splitApplicationIssues} from '../src/services/applicationReviewNotes.js';
test('scroll and layout movement do not invalidate unchanged answers or targets',()=>{
 const a={pageKey:'same',controls:[{id:'city',accepted:'Austin',rect:{x:1,y:2}}]};const b={pageKey:'same',controls:[{id:'city',accepted:'Austin',rect:{x:1,y:300}}]};assert.equal(decisionFingerprint(a),decisionFingerprint(b));assert.notEqual(decisionFingerprint(a),decisionFingerprint({...b,controls:[{id:'city',accepted:'Dallas'}]}));
});
test('optional selection failures are deferred but required facts and invalid fields still block',()=>{
 const fields=[{label:'Skills',type:'custom-select',required:false},{label:'From',type:'text',required:true},{label:'Optional code',type:'text',required:false}];
 const result=splitApplicationIssues([{label:'Skills',reason:'Accepted value does not match intended answer'},{label:'From',reason:'No confirmed answer'},{label:'Optional code',reason:'The website marks this field invalid'}],fields);assert.deepEqual(result.deferred.map(row=>row.label),['Skills']);assert.deepEqual(result.blocking.map(row=>row.label),['From','Optional code']);
});
