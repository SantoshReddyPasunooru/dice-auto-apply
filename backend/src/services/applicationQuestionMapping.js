import { fieldForLabel } from './playbookTemplate.js';
export function applicationProfileKey(label) {
  if(/^(?:school(?: or university)?|university|college|institution)(?: name)?$/i.test(label))return 'school';
  if(/^field of study$|^major$|^discipline$/i.test(label))return 'field_of_study';
  if(/^degree(?: type)?$|^qualification$/i.test(label))return 'degree';
  if(/^preferred first name$/i.test(label))return 'preferred_name';
  if(/^preferred last name$/i.test(label))return 'last_name';
  if(/phone.*extension|extension.*phone|^extension$/i.test(label))return 'phone_extension';
  if(/(?:country|international|dial|calling).*phone.*code|(?:phone|dial|calling).*country.*code|dialing code|calling code/i.test(label))return 'country_phone_code';
  if(/phone.*(?:device|type)|(?:device|type).*phone/i.test(label))return 'phone_device_type';
  // These declarations are more specific than generic work eligibility or address country.
  if (/countr.*(?:citizenship|nationality)/i.test(label)) return 'citizenship_countries';
  if (/citizen or national|permanent resident.*refugee|political asylee/i.test(label)) return 'us_person_status';
  if (/authoriz.*(?:without restrictions|any employer)/i.test(label)) return 'unrestricted_work_authorization';
  return fieldForLabel(label);
}
