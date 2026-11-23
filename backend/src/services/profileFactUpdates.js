import {applicationProfileKey} from './applicationQuestionMapping.js';
import {answerScope} from './scopedApplicationAnswers.js';
export function profileFactUpdates(profile,run,rows,questions){
 const patch={};const records=[...(profile.application_record_facts||[])];
 for(const row of rows){
  const question=questions.find(item=>item.label===row.label);
  if(/^(from|to(?: \(actual or expected\))?|start date|end date)$/i.test(row.label)){
   const binding=question?.recordBinding||null;
   const fact={label:row.label,value:row.value,recordBinding:binding,bindingStatus:binding?'bound':'unbound',sourceJob:run.job_url,fieldId:question?.fieldId||null};
   const index=records.findIndex(item=>item.label===fact.label && item.sourceJob===fact.sourceJob && item.fieldId===fact.fieldId);
   if(index<0)records.push(fact);else records[index]=fact;
   patch.application_record_facts=records;continue;
  }
  const key=applicationProfileKey(row.label);
  if(key&&answerScope(run,row.label)==='customer' && key!=='email')patch[key]=row.value;
 }
 return patch;
}
