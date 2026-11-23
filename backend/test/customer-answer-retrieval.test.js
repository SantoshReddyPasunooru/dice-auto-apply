import test from 'node:test';import assert from 'node:assert/strict';
import {retrieveCustomerAnswer,customerAnswerConcept} from '../src/services/customerAnswerRetrieval.js';
const run={job_url:'https://fico.test/job/1'};
test('paraphrased questions retrieve explicit customer facts with provenance',()=>{
 const profile={race:'Asian',veteran_status:'Not A Veteran',phone:'5551234567'};
 const saved={'Country Phone Code':'+1','Phone Device Type':'Cell Phone'};
 for(const [label,expected] of [['International phone calling code','+1'],['Type of phone device','Cell Phone'],['Please indicate your ethnicity','Asian'],['Military veteran status','Not A Veteran']]){const result=retrieveCustomerAnswer({profile,saved,run,label});assert.equal(result.value,expected);assert.ok(result.source);}
 assert.equal(customerAnswerConcept('Country Phone Code'),'country_phone_code');
});
test('retrieval does not borrow another customer, infer missing facts or reuse consent',()=>{
 assert.equal(retrieveCustomerAnswer({profile:{},saved:{},run,label:'Ethnicity'}),null);
 assert.equal(retrieveCustomerAnswer({profile:{race:'Asian'},saved:{'I agree to terms':'Yes'},run,label:'I consent to the terms'}),null);
 assert.equal(retrieveCustomerAnswer({profile:{country:'USA'},saved:{},run,label:'Country Phone Code'}),null);
});
test('conflicting paraphrased saved answers require resolution',()=>{
 assert.equal(retrieveCustomerAnswer({profile:{},saved:{'Veteran status':'No','Military veteran status':'Yes'},run,label:'Veterans Status'}),null);
});

test('phone extension never falls back to the primary phone number',()=>{
 assert.equal(customerAnswerConcept('Phone Extension'),'phone_extension');
 assert.equal(retrieveCustomerAnswer({profile:{phone:'5551234567'},saved:{'Phone Number':'5551234567'},run,label:'Phone Extension'}),null);
});

test('education paraphrases retrieve current profile facts before older saved wording',()=>{
 const profile={school:'Example University',degree:'Masters',field_of_study:'Computer Science'};
 for(const [label,value] of [['School or University','Example University'],['Field of Study','Computer Science'],['Degree','Masters']])assert.equal(retrieveCustomerAnswer({profile,saved:{Degree:'M.S in Computer Science'},run,label}).value,value);
});

test('degree matching maps explicit level to one website option without conflating degree and major',async()=>{
 const {matchEducationOption}=await import('../src/services/educationOptionMatch.js');
 assert.equal(matchEducationOption('Degree','M.S in Computer Science',["Bachelor's Degree","Master's Degree",'Doctorate']),"Master's Degree");
 assert.equal(matchEducationOption('Degree','Masters',['Master of Science','Master of Arts']),null);
 assert.equal(matchEducationOption('Field of Study','Computer Science',['Science']),null);
});

test('degree abbreviations use saved qualification context and do not guess a different specialization',async()=>{
 const {matchEducationOption}=await import('../src/services/educationOptionMatch.js');
 assert.equal(matchEducationOption('Degree','Masters',['GED','HS','AA','BA','BS','MS','MA'],{savedDegrees:['M.S in Computer Science']}),'MS');
 assert.equal(matchEducationOption('Degree','Masters',['MS','MA']),null);
 assert.equal(matchEducationOption('Degree','Masters',['BA','BS']),null);
 assert.equal(matchEducationOption('Degree','Master of Science',['MS','MA']),'MS');
});
