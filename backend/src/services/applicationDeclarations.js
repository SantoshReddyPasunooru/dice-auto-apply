// Question intents preserve distinctions between related legal/personal declarations.
export function declarationKey(label){
 const text=String(label||'');
 if(/immigration.related support|immigration related support/i.test(text)&&/documentation|f.?1.*opt|stem.*opt|cpt|j.?1/i.test(text))return 'immigration_support_required';
 if(/eligible to work|legally authorized to work/i.test(text))return 'work_eligible';
 if(/(?:age\s*18|18 years|eighteen).*(?:over|older)|(?:over|older).*\b18\b/i.test(text))return 'over_18';
 if(/perform.*essential functions/i.test(text))return 'can_perform_essential_functions';
 if(/meet.*preferred qualifications/i.test(text))return 'meets_preferred_qualifications';
 if(/spouse|partner/i.test(text)&&/armed forces|military|national guard/i.test(text))return 'military_spouse_status';
 if(/currently serving|have you served/i.test(text)&&/armed forces|national guard/i.test(text))return 'military_service_status';
 if(/agreement or policy/i.test(text)&&/restrict|prohibit/i.test(text))return 'employment_restrictions';
 return null;
}
export function declarationAnswer(label,profile={}){
 const key=declarationKey(label);if(!key)return null;
 const explicit=profile[key];
 if(explicit!==null&&explicit!==undefined&&String(explicit).trim()!=='')return {value:typeof explicit==='boolean'?(explicit?'Yes':'No'):String(explicit),source:'Customer profile: '+key};
 if(key==='immigration_support_required'){
  const visa=String(profile.work_auth||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  // The question explicitly defines documentation for the customer's saved status as Yes.
  if((/f1.*(?:opt|cpt)|stemopt/.test(visa)&&/f.?1.*(?:opt|cpt)|stem.*opt/i.test(label)) || (/j1/.test(visa)&&/j.?1/i.test(label)))return {value:'Yes',source:'Explicit question condition matched to saved work_auth; distinct from ordinary sponsorship'};
 }
 return null;
}
