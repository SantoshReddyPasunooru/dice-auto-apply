// Expand wording only when all demographic qualifiers are explicit saved facts.
// This never predicts a protected characteristic from a name, resume or screenshot --
// every branch below only restates a fact the customer already gave, in whichever exact
// legal phrasing THIS employer's own options use, and only acts when that restatement
// uniquely matches exactly one of them.
export function matchDisclosureOption(label,value,options,profile) {
 // Confirmed live: employers rarely render the bare word "ethnicity" as the question's
 // own label -- Globus Medical's Workday instance (and others) phrase it as a full
 // sentence ("Please select the ethnicity that most closely aligns with your
 // self-identification."). An exact-match guard here missed every one of those and
 // this matcher never got a chance to run.
 if(/\bethnicity\b/i.test(label)) {
  const race=String(value).trim().toLowerCase();
  const noHispanic=/^(no|false|not hispanic(?: or latino)?|non.hispanic)$/i.test(String(profile.hispanic).trim());
  const us=/^(us|usa|united states(?: of america)?)$/i.test(String(profile.country).trim());
  if(!noHispanic || !us)return null;
  const matches=options.filter(option=>option.split('(')[0].trim().toLowerCase()===race && /\(not hispanic or latino\)/i.test(option) && /\(united states(?: of america)?\)/i.test(option));
  return matches.length===1?matches[0]:null;
 }
 // Veteran self-identification (OFCCP/VEVRAA form) always renders as one of three
 // standard choices, worded slightly differently per employer but unambiguous in
 // meaning -- a saved fact like "not a veteran" (informal) legitimately never matches
 // any of them via plain exact/alias text comparison.
 if(/veteran/i.test(label)) {
  const status=String(value).trim().toLowerCase();
  const isVeteran=/(?:^|\b)(?:i am a |identify as )?(?:a )?protected veteran\b/.test(status) && !/not\b|non.?\b/.test(status);
  const notVeteran=/not a (?:protected )?veteran|^no$|non.?veteran|not\b.*veteran/.test(status);
  const declines=/decline|prefer not|wish not|do not wish|don.t wish|do not want|don.t want/.test(status);
  if(!isVeteran && !notVeteran && !declines)return null; // the saved fact itself is ambiguous -- never guess
  const matches=options.filter(option=>{
   const text=option.toLowerCase();
   if(isVeteran)return /identify as (?:one or more of the )?classifications? of a protected veteran/.test(text);
   if(notVeteran)return /i am not a protected veteran|not a protected veteran/.test(text) && !/identify/.test(text);
   return /don.t wish|do not wish|prefer not to|decline/.test(text);
  });
  return matches.length===1?matches[0]:null;
 }
 return null;
}
