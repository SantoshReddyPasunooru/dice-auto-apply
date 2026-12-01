import {cachedContextChoice} from './applicationResolutionCache.js';
import {customerAnswerConcept,retrieveCustomerAnswer} from './customerAnswerRetrieval.js';
import {matchEducationOption} from './educationOptionMatch.js';
import {matchDisclosureOption} from './disclosureOptionMatch.js';
const norm=value=>String(value??'').toLowerCase().replace(/[.’']/g,'').replace(/[^a-z0-9+]+/g,' ').trim();
const alias=value=>{const s=norm(value);return /^(mobile|cell|cell phone|mobile phone|cellular)$/.test(s)?'mobile':/^(usa|us|united states|united states of america)$/.test(s)?'united states':/^(true|yes)$/.test(s)?'yes':/^(false|no)$/.test(s)?'no':s;};
// These declarations never use an unconstrained semantic option choice.
export const protectedQuestion=label=>/citizen|national|visa|sponsor|authoriz|legally|criminal|disab|gender|race|ethnic|hispanic|veteran|ever.*(?:employ|work)|previous.*employ|previously applied|relatives?|predecessor firms?|temporary agency|(?:may|can) we contact|hear about|how.*find.*(?:job|position)|consent|opt.in|sms|whatsapp|terms|certif|attest|essential functions|preferred qualifications|armed forces|military|agreement or policy/i.test(label);
export async function resolveContextualAnswer({field,context,run,value,source,chooseEquivalent,chooseFact}){
 const fact=retrieveCustomerAnswer({profile:context.profile,saved:context.savedAnswers,run,label:field.label});
 let intended=value??fact?.value;
 let evidence=source||fact?.source||'Confirmed customer context';
 if((intended==null || intended==='') && chooseFact && !customerAnswerConcept(field.label) && !protectedQuestion(field.label) && !/^(from|to(?: \(actual or expected\))?|start date|end date)$/i.test(field.label)){const mapped=await cachedContextChoice({run,field,context,kind:'fact'},()=>chooseFact({field,context}));if(mapped && typeof mapped.value!=='object'){intended=mapped.value;evidence=mapped.source;}}
 if(intended==null || intended==='')return {status:'missing',reason:'No confirmed customer fact available for this question'};
 const options=[...new Set((field.options||[]).filter(option=>String(option).trim()&&!/^(select one|choose one|choose an option)$/i.test(option)))];
 if(!options.length)return {status:'resolved',value:intended,source:evidence,strategy:'confirmed_fact',evidenceValue:intended};
 const result=(answer,strategy)=>({status:'resolved',value:answer,source:evidence,strategy,evidenceValue:intended});
 const exact=options.filter(option=>norm(option)===norm(intended));if(exact.length===1)return result(exact[0],'exact_option');
 const equivalent=options.filter(option=>alias(option)===alias(intended));if(equivalent.length===1)return result(equivalent[0],'equivalent_option');
 const degree=matchEducationOption(field.label,intended,options,{degree:context.profile.degree,savedDegrees:Object.entries(context.savedAnswers).filter(([key])=>/^degree$/i.test(key)).map(([,value])=>value)});
 if(degree)return result(degree,'qualification_equivalence');
 const disclosure=matchDisclosureOption(field.label,intended,options,context.profile);if(disclosure)return result(disclosure,'explicit_declaration_mapping');
 const unavailable=()=>({status:'unresolved',value:intended,source:evidence,reason:'No unique equivalent website option was confirmed',strategy:'requires_option_resolution'});
 if(protectedQuestion(field.label)||!chooseEquivalent)return unavailable();
 const choice=await cachedContextChoice({run,field:{...field,options},context,intended,kind:'option'},()=>chooseEquivalent({field:{...field,options},intended,source:evidence,context}));
 if(typeof choice!=='string'||!options.includes(choice))return unavailable();
 return result(choice,'contextual_model_equivalence');
}
