import {declarationAnswer} from './applicationDeclarations.js';
import {applicationProfileKey} from './applicationQuestionMapping.js';
import {answerScope} from './scopedApplicationAnswers.js';
const normalize=text=>String(text||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// Canonical concepts retrieve explicit facts; similarity alone never invents a declaration.
export function customerAnswerConcept(label){
 const text=normalize(label);
 if(/phone.*extension|extension.*phone|^extension$/.test(text))return 'phone_extension';
 if(/(?:country|international|dial|calling).*phone.*code|(?:phone|dial|calling).*country.*code|dialing code|calling code/.test(text))return 'country_phone_code';
 if(/phone.*(?:device|type)|(?:device|type).*phone/.test(text))return 'phone_device_type';
 if(/hispanic|latino/.test(text)&&!/^ethnicity$/.test(text))return 'hispanic';
 const key=applicationProfileKey(label);return key && key!=='hitl'?key:null;
}
export function retrieveCustomerAnswer({profile,saved={},run,label}){
 if(answerScope(run,label)!=='customer')return null;
 const declaration=declarationAnswer(label,profile);if(declaration)return {...declaration,concept:customerAnswerConcept(label)};
 const concept=customerAnswerConcept(label);if(!concept)return null;
 const present=value=>value!==undefined&&value!==null&&String(value).trim()!=='';
 const aliases={country_phone_code:['country_phone_code','phone_country_code','calling_code','dial_code'],phone_device_type:['phone_device_type','phone_type']};
 const direct=(aliases[concept]||[concept]).filter(key=>present(profile[key])).map(key=>({value:profile[key],source:'Customer profile: '+key}));
 const matches=Object.entries(saved).filter(([question,value])=>present(value)&&answerScope(run,question)==='customer'&&customerAnswerConcept(question)===concept).map(([question,value])=>({value,source:'Saved customer answer: '+question}));
 const candidates=direct.length?direct:matches;
 const values=new Set(candidates.map(item=>normalize(item.value)));
 if(values.size!==1)return null;
 return {...candidates[0],concept};
}
