import test from 'node:test';
import assert from 'node:assert/strict';
import { strictProfileReadiness, requireCompleteProfile } from '../src/services/strictProfileReadiness.js';
test('incomplete profiles are blocked with named missing fields', () => {
  const person={email:'customer@example.com',name:'Test Customer'};
  const result=strictProfileReadiness(person);
  assert.equal(result.ready,false);
  for(const key of ['phone','address_line1','postal_code','chrome_profile']) assert.ok(result.missing.some(item=>item.key===key));
  assert.throws(()=>requireCompleteProfile(person),/complete the customer profile/);
});
// Confirmed live: the profile editor only ever saves the street address under
// address_line1 (no underscore) and never collects separate city/state fields at all --
// only a single combined "location" field (already required by the core passport
// check). Requiring address_line_1/city/state here made a real, already-filled address
// permanently invisible, with no way to fix it through the editor the customer is shown.
test('a real street address saved by the actual profile editor (address_line1, no underscore) is recognized', () => {
  const person={email:'customer@example.com',name:'Test Customer',address_line1:'10 Example Street',postal_code:'78701'};
  const result=strictProfileReadiness(person);
  assert.ok(!result.missing.some(item=>item.key==='address_line1'));
  assert.ok(!result.missing.some(item=>item.key==='postal_code'));
  assert.ok(!result.missing.some(item=>item.key==='city'), 'city/state are not separately collected fields and must not be required');
  assert.ok(!result.missing.some(item=>item.key==='state'));
});
test('optional address extension and demographic fields do not become requirements', () => {
  const result=strictProfileReadiness({email:'customer@example.com'});
  for(const key of ['address_line_2','phone_extension','gender','race']) assert.ok(!result.missing.some(item=>item.key===key));
});
