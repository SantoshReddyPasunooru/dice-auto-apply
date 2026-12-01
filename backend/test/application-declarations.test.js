import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
process.env.DICE_PROJECT_ROOT=fs.mkdtempSync(path.join(os.tmpdir(),'declaration-test-'));process.env.DICE_DB_PATH=path.join(process.env.DICE_PROJECT_ROOT,'test.db');
const {declarationAnswer,declarationKey}=await import('../src/services/applicationDeclarations.js');const {ruleAnswerFor,reuseSavedAnswer}=await import('../src/services/jobAnswerFill.js');const {retrieveCustomerAnswer}=await import('../src/services/customerAnswerRetrieval.js');const {claimChangedPageRecovery}=await import('../src/services/applicationRecoveryBudget.js');
export const support='Will you, now or in the future, require any immigration related support or sponsorship from Capital One to maintain U.S. work authorization? Please note, immigration related support does include documentation needed for F-1 OPT, F-1 STEM OPT, F-1 CPT and J-1. If you require this type of support, your answer to this question will be Yes.';
test('long declaration wording maps to distinct explicit customer facts',()=>{
 const cases=[['Are you eligible to work in the country in which this position is located?','work_eligible'],['Are you age 18 or over?','over_18'],['Are you able to perform the essential functions of the job, with or without reasonable accommodations?','can_perform_essential_functions'],['Do you meet the Preferred Qualifications for this role as specified in the job description?','meets_preferred_qualifications'],['Are you currently serving, or have you served in the Armed Forces of the United States of America?','military_service_status'],['Are you a spouse or partner of someone serving, or who served in the Armed Forces of the United States of America?','military_spouse_status']];for(const [label,key] of cases)assert.equal(declarationKey(label),key);
});
test('the expanded OPT support condition does not borrow generic No sponsorship',()=>{
 const profile={needs_sponsorship:false,work_auth:'F1-Stem OPT',work_eligible:'Yes',over_18:'Yes'};
 assert.equal(declarationAnswer(support,profile).value,'Yes');assert.equal(ruleAnswerFor({label:support,options:['Yes','No']},profile),'Yes');assert.equal(retrieveCustomerAnswer({profile,saved:{},run:{job_url:'https://capitalone.test/job'},label:support}).value,'Yes');
});
test('military spouse, ability and role qualification answers are not invented from other facts',()=>{
 for(const label of ['Are you a spouse or partner of someone serving in the Armed Forces?','Are you able to perform the essential functions?','Do you meet the Preferred Qualifications?'])assert.equal(ruleAnswerFor({label,options:['Yes','No']},{veteran_status:'Not A Veteran',disability_status:'No',degree:'MS'}),'');
 assert.equal(reuseSavedAnswer({label:support,options:['Yes','No']},{'Will you require sponsorship?':'No'}),'');
});
test('cosmetic heading changes cannot restart the same paused form forever; changed facts reset recovery',()=>{
 const key=JSON.stringify(['/job/apply',['Questions'],['current step 3']]);assert.equal(claimChangedPageRecovery(1,key,'facts-v1'),1);assert.equal(claimChangedPageRecovery(1,JSON.stringify(['/job/apply',['Errors Found','Questions'],['current step 3']]),'facts-v1'),2);assert.equal(claimChangedPageRecovery(1,key,'facts-v1'),0);assert.equal(claimChangedPageRecovery(1,key,'facts-v2'),1);
});

test('saved employer declarations match paraphrases without leaking to a different employer',async()=>{
 const {saveScopedAnswer,scopedAnswer}=await import('../src/services/scopedApplicationAnswers.js');const run={job_url:'https://capitalone.test/job/1'};saveScopedAnswer(77,run,'Are you under an agreement or policy with an employer that would restrict hiring?','No');assert.equal(scopedAnswer(77,{job_url:'https://capitalone.test/job/2'},'Do you have an agreement or policy with your employer which would prohibit accepting this role?'),'No');assert.equal(scopedAnswer(77,{job_url:'https://other.test/job/2'},'Do you have an agreement or policy with your employer which would prohibit accepting this role?'),undefined);
});
test('confirmed Workday prior employment default is customer-specific and excludes skills questions', async () => {
  const { upsertAnswer } = await import('../src/models/applicationAnswerModel.js');
  const { scopedAnswer, WORKDAY_PRIOR_EMPLOYMENT_DEFAULT } = await import('../src/services/scopedApplicationAnswers.js');
  const { saveProfile } = await import('../src/services/profileService.js');
  const first = { job_url: 'https://pillsburylaw.wd5.myworkdayjobs.com/External/job/1', company: 'Pillsbury' };
  const second = { job_url: 'https://icf.wd5.myworkdayjobs.com/External/job/2', company: 'ICF' };
  fs.mkdirSync(path.join(process.env.DICE_PROJECT_ROOT, 'data'), { recursive: true });
  const { id } = saveProfile('prior-employment@example.test', { name: 'Test Applicant' });
  const other = saveProfile('other-prior-employment@example.test', { name: 'Other Applicant' });
  upsertAnswer({ profileId: id, label: WORKDAY_PRIOR_EMPLOYMENT_DEFAULT, value: 'No' });
  assert.equal(scopedAnswer(id, first, 'Were you previously employed by Pillsbury?'), 'No');
  assert.equal(scopedAnswer(id, second, 'Have you ever worked for ICF?'), 'No');
  assert.equal(scopedAnswer(id, first, 'Have you worked with SAP?'), undefined);
  assert.equal(scopedAnswer(other.id, first, 'Were you previously employed by Pillsbury?'), undefined);
});
