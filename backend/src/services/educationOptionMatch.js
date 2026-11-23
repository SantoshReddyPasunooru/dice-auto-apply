export function matchEducationOption(label,value,options,context={}){
 if(!/^degree(?: type)?$|^qualification$/i.test(label))return null;
 const norm=text=>String(text).toLowerCase().replace(/[.’']/g,'').replace(/\s+/g,' ').trim();
 const level=text=>{const s=norm(text);return /\b(master|masters|msc|ms|ma|mba|meng)\b/.test(s)?'master':/\b(bachelor|bachelors|bsc|bs|ba|beng)\b/.test(s)?'bachelor':/\b(phd|doctor|doctorate)\b/.test(s)?'doctorate':null;};
 const specific=text=>{const s=norm(text);return /\b(msc|ms|master(?:s)? of science)\b/.test(s)?'ms':/\b(ma|master(?:s)? of arts)\b/.test(s)?'ma':/\b(mba|business administration)\b/.test(s)?'mba':/\b(bsc|bs|bachelor(?:s)? of science)\b/.test(s)?'bs':/\b(ba|bachelor(?:s)? of arts)\b/.test(s)?'ba':null;};
 const exact=options.filter(option=>norm(option)===norm(value));if(exact.length===1)return exact[0];
 const wanted=level(value);if(!wanted)return null;
 const matches=options.filter(option=>level(option)===wanted);
 if(matches.length===1)return matches[0];
 // Use explicit qualification evidence, not the subject alone, to distinguish MS/MA/MBA.
 const evidence=[value,context.degree,...(context.savedDegrees||[])].filter(text=>level(text)===wanted).map(specific).filter(Boolean);
 const kinds=[...new Set(evidence)];if(kinds.length!==1)return null;
 const qualified=matches.filter(option=>specific(option)===kinds[0]);return qualified.length===1?qualified[0]:null;
}
