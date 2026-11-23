import { passportCompleteness, PASSPORT_PLAIN, PASSPORT_REQUIRED } from './applyPassport.js';
import { profileFlags } from './chromeProfileService.js';
// Confirmed live: this previously checked person.address_line_1 (with an underscore),
// but the actual profile editor (ProfilePage.jsx/ProfilesPage.jsx) saves the SAME field
// as address_line1 (no underscore) -- a real, already-filled street address was
// invisible to this check under the wrong key, permanently blocking "ready" with no way
// to fix it through the editor the customer is actually shown. Likewise, city/state were
// required as their own separate fields, but the profile editor never collects those --
// only a single combined "location" field (e.g. "Austin, Texas"), already required by
// the core passport check (applyPassport.js) and already what answers a job's own
// City/Location question elsewhere (see formQuestions.js's answerFor) -- requiring
// city/state as distinct, separately-collected fields was an unreachable gate.
export const ADDRESS_REQUIRED = { address_line1: 'Street address', postal_code: 'Postal code' };
export function strictProfileReadiness(person) {
  const passport = passportCompleteness(person);
  const missing = passport.missing.map((key) => ({ key, label: PASSPORT_PLAIN[key] || key }));
  for (const [key, label] of Object.entries(ADDRESS_REQUIRED)) if (!String(person[key] ?? '').trim()) missing.push({key,label});
  try { profileFlags(person.chrome_profile, person.email); } catch { missing.push({key:'chrome_profile',label:'Verified dedicated customer Chrome'}); }
  const total=PASSPORT_REQUIRED.length+Object.keys(ADDRESS_REQUIRED).length+1;
  return { ready: missing.length === 0, missing, completed: total-missing.length, total };
}
export function requireCompleteProfile(person) {
  const status = strictProfileReadiness(person);
  if (!status.ready) throw Object.assign(new Error(`${person.name || person.email} (${person.email}): complete the customer profile before starting any job. Missing: ${status.missing.map((item)=>item.label).join(', ')}.`), { status:400 });
  return status;
}
