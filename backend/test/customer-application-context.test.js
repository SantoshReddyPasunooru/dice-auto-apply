import test from 'node:test';import assert from 'node:assert/strict';
import {assembleCustomerApplicationContext} from '../src/services/customerApplicationContext.js';
test('full application profile and saved records travel together without a fixed field whitelist',()=>{
 const result=assembleCustomerApplicationContext({email:'ada@example.test',school:'Example',education:[{school:'Example',degree:'MS',from:'2022',to:'2024'}],custom_application_fact:'Confirmed custom fact'}, {'Field of Study':'Computer Science'});
 assert.equal(result.profile.education[0].from,'2022');assert.equal(result.profile.custom_application_fact,'Confirmed custom fact');assert.equal(result.savedAnswers['Field of Study'],'Computer Science');assert.equal(result.customerEmail,'ada@example.test');
});
test('context excludes credentials, secret-labelled answers and browser metadata recursively',()=>{
 const result=assembleCustomerApplicationContext({email:'ada@example.test',password:'HIDDEN',chrome_profile:'HIDDEN',education:[{school:'Example',api_key:'HIDDEN'}]}, {'Employer password':'HIDDEN','School':'Example'});
 assert.equal(JSON.stringify(result).includes('HIDDEN'),false);assert.equal(result.savedAnswers.School,'Example');
});
