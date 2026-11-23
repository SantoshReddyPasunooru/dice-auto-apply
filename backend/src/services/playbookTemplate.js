import {declarationKey} from './applicationDeclarations.js';
import fs from 'node:fs';
import { extractQuestions } from './formQuestions.js';
import { questionKey } from '../models/applicationAnswerModel.js';

export function usableResumePath(filePath) {
  const value = String(filePath || '').trim();
  if (!value) return false;
  try {
    return fs.statSync(value).isFile();
  } catch {
    return false;
  }
}

export function profileFields(profile = {}) {
  const parts = String(profile.name || '').trim().split(/\s+/).filter(Boolean);
  return {
    first_name: parts[0] || '',
    last_name: profile.last_name || parts.slice(1).join(' '),
    email: profile.email || '',
    phone: profile.phone || '',
    linkedin_url: profile.linkedin_url || '',
    github_url: profile.github_url || '',
    portfolio_url: profile.portfolio_url || '',
    default_resume: profile.default_resume || profile.resume_path || '',
    resume_path: profile.resume_path || profile.default_resume || '',
    location: looksLikeLocation(profile.location) ? profile.location : '',
    work_auth: profile.work_auth || '',
    gender: profile.gender || '',
    veteran_status: profile.veteran_status || '',
    disability_status: profile.disability_status || '',
    race: profile.race || '',
    current_title: profile.current_title || '',
    current_company: profile.current_company || '',
    years_experience: profile.years_experience == null || profile.years_experience === ''
      ? ''
      : String(profile.years_experience),
    expected_salary: profile.expected_salary || '',
    how_did_you_hear: profile.how_did_you_hear || '',
    available_to_start: profile.available_to_start || '',
    immigration_support_required: boolYesNo(profile.immigration_support_required),
    can_perform_essential_functions: boolYesNo(profile.can_perform_essential_functions),
    meets_preferred_qualifications: boolYesNo(profile.meets_preferred_qualifications),
    military_service_status: boolYesNo(profile.military_service_status),
    military_spouse_status: boolYesNo(profile.military_spouse_status),
    employment_restrictions: boolYesNo(profile.employment_restrictions),
    work_eligible: boolYesNo(profile.work_eligible) || profile.work_eligible || '',
    over_18: boolYesNo(profile.over_18) || profile.over_18 || '',
    non_compete: boolYesNo(profile.non_compete) || profile.non_compete || '',
    needs_sponsorship: boolYesNo(profile.needs_sponsorship)
      || (/opt|f-?1|h-?1b|visa/i.test(String(profile.work_auth || '')) ? 'Yes' : ''),
    hispanic: profile.hispanic || '',
    country: profile.country || countryFromLocation(profile.location) || '',
    preferred_name: profile.preferred_name || parts[0] || '',
    open_to_relocation: typeof profile.open_to_relocation === 'boolean'
      ? boolYesNo(profile.open_to_relocation)
      : (profile.open_to_relocation || ''),
  };
}

export function fieldForLabel(label) {
  const declaration=declarationKey(label);if(declaration)return declaration;
  const text = String(label || '');
  if (/preferred (first )?name/i.test(text)) return 'preferred_name';
  if (/first.?name|given.?name/i.test(text)) return 'first_name';
  if (/last.?name|family.?name|surname/i.test(text)) return 'last_name';
  // A BARE "Name" (nothing else -- not "Company Name", "School Name", etc.) is almost
  // always a signature/self-certification field (confirmed live: Workday's CC-305
  // voluntary disability self-ID form asks for exactly this) -- without this it fell
  // through to no mapping at all and the field was left with no answer, every time.
  if (/^name\s*\*?$/i.test(text.trim())) return 'name';
  if (/email/i.test(text) && !/school|college|univers/i.test(text)) return 'email';
  if (/phone|mobile|cell|tel/i.test(text)) return 'phone';
  if (/linkedin/i.test(text)) return 'linkedin_url';
  if (/github/i.test(text)) return 'github_url';
  if (/resume|cv/i.test(text)) return 'default_resume';
  if (/legally authorized|authorized to work|eligible to work/i.test(text)) return 'work_eligible';
  if (/how did you hear|hear about (this|us|the)/i.test(text)) return 'how_did_you_hear';
  if (/\b(salary|compensation|pay expectations|expected pay)\b/i.test(text) && !/history|current salary|last salary/i.test(text)) {
    return 'expected_salary';
  }
  if (/at least 18|18 years or older|over 18/i.test(text)) return 'over_18';
  if (/non-compete|non-solicitation|former employer/i.test(text)) return 'non_compete';
  if (/years? of experience|years experience/i.test(text)) return 'years_experience';
  if (/available to start|start date|when can you start/i.test(text)) return 'available_to_start';
  if (/require.*sponsor|need.*sponsor|visa.*sponsor|immigration support/i.test(text)) return 'needs_sponsorship';
  if (/hispanic|latino/i.test(text)) return 'hispanic';
  if (/veteran/i.test(text)) return 'veteran_status';
  if (/disabilit/i.test(text)) return 'disability_status';
  if (/\bgender\b/i.test(text)) return 'gender';
  if (/\brace\b|ethnicity/i.test(text)) return 'race';
  if (/current.*title|job.*title/i.test(text) && !/hear about/i.test(text)) return 'current_title';
  if (/current company|current employer/i.test(text)) return 'current_company';
  if (/relocat/i.test(text)) return 'open_to_relocation';
  if (/visa would be required|type of visa|work.?auth/i.test(text)) return 'work_auth';
  if (/location|city/i.test(text) && !/job is located/i.test(text)) return 'location';
  if (/^country\b|country of residence/i.test(text)) return 'country';
  return null;
}

export function placeholderFor(label, value, profile = {}) {
  const field = fieldForLabel(label);
  if (field) return `{{profile.${field}}}`;
  return String(value || '');
}

export function templatizeQuestions(questions = [], profile = {}) {
  return questions.map((question) => ({
    ...question,
    raw_value: question.value,
    value: placeholderFor(question.label, question.value, profile),
  }));
}

export function actionFor(question = {}) {
  if (question.role === 'upload' || /resume|cv/i.test(question.label || '')) return 'attach';
  if (question.role === 'checkbox') return 'check';
  if (question.role === 'combobox') return 'select';
  if (question.role === 'button') return 'click';
  return 'fill';
}

export function draftPlaybook({ job = {}, snapshot = '' } = {}) {
  const questions = extractQuestions(snapshot).map((row) => ({
    ...row,
    field: fieldForLabel(row.label),
    value: '',
    action: actionFor(row),
    required: Boolean(row.required || /\*$/.test(row.label || '')),
    key: questionKey(row.label),
  }));
  return {
    questions,
    playbook: renderTemplate({ job, questions, snapshot }),
  };
}

export function questionsFromForm({ snapshot = '', code = '', profile = {} } = {}) {
  const recorded = collectAnswers({ snapshot, code });
  const recordedBy = new Map(recorded.map((row) => [normalize(row.label), row]));
  const merged = [];
  const seen = new Set();

  function add(row) {
    const key = normalize(row.label);
    if (!key || seen.has(key)) return;
    seen.add(key);
    const field = fieldForLabel(row.label);
    const recordedValue = String(row.value || '').trim();
    let value = recordedValue
      ? placeholderFor(row.label, recordedValue, profile)
      : (field ? `{{profile.${field}}}` : '');
    if (!value && /hybrid role|come into the office four days/i.test(row.label || '')) value = 'Yes';
    if (!value && /consent/i.test(row.label || '') && row.role === 'checkbox') value = 'checked';
    if (!value && /sexual orientation/i.test(row.label || '')) value = 'Heterosexual';
    if (!value && /i identify as/i.test(row.label || '') && !/gender|sexual/i.test(row.label || '')) value = 'Straight';
    if (!value && /veteran|disabilit|race|ethnicity/i.test(row.label || '')) {
      value = 'Decline to self-identify';
    }
    if (!value && row.required) value = '{{hitl}}';
    merged.push({
      ...row,
      field,
      raw_value: recordedValue,
      value,
      action: actionFor(row),
      required: Boolean(row.required || /\*$/.test(row.label || '')),
    });
  }

  for (const row of recorded) add(row);
  for (const row of extractQuestions(snapshot)) {
    add({ ...row, ...(recordedBy.get(normalize(row.label)) || {}) });
  }
  return merged;
}

export function renderTemplate({ job = {}, questions = [], snapshot = '' } = {}) {
  const title = job.job_title || titleFromSnapshot(snapshot) || '';
  const submit = submitLabelFromSnapshot(snapshot) || 'Submit application';
  const fields = questions.filter((question) => String(question.label || '').trim());
  const lines = [
    `# Apply: ${title} at ${job.company || ''}`,
    '',
    '## Job',
    `1. Open the URL - ${job.job_url || ''}`,
    title ? `- Title: ${title}` : '',
    job.company ? `- Company: ${job.company}` : '',
    '',
    '## Replay rules',
    '- Use only playwright-cli commands from .github/playwright_CLISkills.md.',
    '- After open and after every click, run snapshot. Never reuse a ref from a previous step.',
    '- Find each field by its exact label below, then fill, select, check, or upload.',
    '- Replace {{profile.*}} from the bound profile. Do not invent answers.',
    '- Keep answers that are not placeholders exactly as written. Those are job-specific.',
    '- If a required field has no answer, stop and wait for a human.',
    '- After submit, snapshot. Stop when the page shows thank you or application submitted.',
    '',
    '## Steps',
    `1. playwright-cli open "${job.job_url || ''}"`,
    '2. playwright-cli snapshot',
    '3. If the application form is not visible, click the button labeled Apply, then snapshot.',
    '4. Scroll until the first field below is visible.',
  ];
  let step = 5;
  for (const question of fields) {
    lines.push(`${step}. ${stepFor(question)}`);
    step += 1;
  }
  lines.push(`${step}. playwright-cli snapshot`);
  step += 1;
  lines.push(`${step}. Click the button labeled "${submit}"`);
  step += 1;
  lines.push(`${step}. playwright-cli snapshot`);
  step += 1;
  lines.push(`${step}. playwright-cli screenshot`);
  step += 1;
  lines.push(`${step}. Stop when the page confirms the application was submitted.`);
  lines.push('');
  lines.push('## Fields');
  for (const question of fields) {
    lines.push(`${question.label} - ${question.action || actionFor(question)} - ${question.value}`);
  }
  lines.push('');
  return lines.filter((line, index, all) => line !== '' || all[index - 1] !== '').join('\n');
}

export function bindPlaybook(template, profile = {}, extras = {}) {
  const fields = { ...profileFields(profile), ...extraFields(extras) };
  const bound = String(template || '').replace(/\{\{profile\.([a-z0-9_]+)\}\}/gi, (_, key) => fields[key] || '');
  return applyAnswerDefaults(bindFieldAnswers(bindHitlAnswers(bound, extras), extras));
}

export function missingBindings(template, profile = {}) {
  const fields = profileFields(profile);
  const keys = [...String(template || '').matchAll(/\{\{profile\.([a-z0-9_]+)\}\}/gi)].map((match) => match[1]);
  return [...new Set(keys)]
    .filter((key) => {
      const value = String(fields[key] || '').trim();
      if (key === 'default_resume' || key === 'resume_path') return !usableResumePath(value);
      return !value;
    })
    .map((key) => `profile.${key}`);
}

export function hitlQuestions(template, profile = {}) {
  const missing = new Set(missingBindings(template, profile).map((key) => key.replace(/^profile\./, '')));
  return String(template || '').split('\n').flatMap((line) => {
    const raw = line.trim();
    if (!raw || /^(#|\d+\.|- |playwright-cli)/i.test(raw)) return [];
    const match = raw.match(/^(.+?)\s+-\s+(?:(?:fill|select|check|uncheck|attach|click)\s+-\s+)?(.+)$/i);
    if (!match) return [];
    if (/\{\{hitl\}\}/i.test(match[2] || '')) {
      return [{
        label: match[1].trim(),
        field: 'hitl',
        key: match[1].trim(),
        attach: /\battach\s+-\s+/i.test(raw) || /resume|cv/i.test(match[1]),
        value: '',
      }];
    }
    const field = String(match[2] || '').match(/\{\{profile\.([a-z0-9_]+)\}\}/i)?.[1];
    if (!field || !missing.has(field)) return [];
    return [{
      label: match[1].trim(),
      field,
      key: `profile.${field}`,
      attach: /\battach\s+-\s+/i.test(raw) || /resume|cv/i.test(match[1]),
      value: '',
    }];
  });
}

export function collectAnswers({ snapshot = '', code = '' } = {}) {
  const merged = new Map();
  for (const row of [...answersFromSnapshot(snapshot), ...answersFromCode(code)]) {
    if (!row.label || !String(row.value || '').trim()) continue;
    merged.set(normalize(row.label), row);
  }
  if (![...merged.values()].some((row) => /resume|cv/i.test(row.label))) {
    const upload = String(code).match(/setInputFiles\(\s*['"]([^'"]+)['"]/);
    if (upload) merged.set('resume/cv', { label: 'Resume/CV*', value: upload[1], role: 'upload' });
  }
  return [...merged.values()];
}

function answersFromSnapshot(tree) {
  return [...String(tree || '').matchAll(/(textbox|combobox|searchbox|checkbox) "([^"]+)" \[ref=[^\]]+\](?::\s*(.+))?/g)]
    .map((match) => ({
      label: match[2],
      value: String(match[3] || '').trim(),
      role: match[1],
    }));
}

function answersFromCode(code) {
  const rows = [];
  const text = String(code || '');
  const labeled = text.matchAll(
    /getBy(?:Label|Placeholder|Text)\(\s*['"]([^'"]+)['"][^)]*\)\.(?:fill|type|selectOption|setInputFiles)\(\s*['"]([^'"]+)['"]/g,
  );
  for (const match of labeled) {
    rows.push({
      label: match[1],
      value: match[2],
      role: /resume|cv|\.(pdf|docx)$/i.test(match[2]) ? 'upload' : 'textbox',
    });
  }
  const roles = text.matchAll(
    /getByRole\(\s*['"]([^'"]+)['"]\s*,\s*\{\s*name:\s*['"]([^'"]+)['"][\s\S]*?\)\.(?:fill|type|selectOption|setInputFiles|check)\(\s*(?:['"]([^'"]+)['"])?/g,
  );
  for (const match of roles) {
    rows.push({
      label: match[2],
      value: match[3] || 'checked',
      role: match[1] === 'checkbox' ? 'checkbox' : (/resume|cv|\.(pdf|docx)$/i.test(match[3] || '') ? 'upload' : match[1]),
    });
  }
  return rows;
}

function stepFor(question) {
  const action = question.action || actionFor(question);
  const label = question.label;
  const value = question.value;
  if (action === 'attach') {
    return `Find "${label}", click Attach, then playwright-cli upload "${value}"`;
  }
  if (action === 'check') return `Check the checkbox labeled "${label}"`;
  if (action === 'select') return `Select "${value}" in the combobox labeled "${label}"`;
  if (action === 'click') return `Click "${label}"`;
  return `Fill the ${question.role || 'textbox'} labeled "${label}" with ${value}`;
}

function titleFromSnapshot(snapshot) {
  return String(snapshot || '').match(/heading "([^"]+)" \[level=1\]/)?.[1] || '';
}

function submitLabelFromSnapshot(snapshot) {
  return String(snapshot || '').match(/button "(Submit[^"]*)"/i)?.[1] || '';
}

function valuesMatch(left, right) {
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const digitsA = String(left).replace(/\D/g, '');
  const digitsB = String(right).replace(/\D/g, '');
  if (digitsA.length >= 7 && digitsA === digitsB) return true;
  return a.includes(b) || b.includes(a);
}

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[*:\s]+/g, ' ').trim();
}

function bindFieldAnswers(template, extras = {}) {
  const values = Object.fromEntries(Object.entries(extras).map(([key, value]) => [
    normalize(String(key).replace(/^profile\./, '')),
    String(value || '').trim(),
  ]));
  return String(template || '').split('\n').map((line) => {
    const field = line.match(/^(.+?)\s+-\s+(fill|select|check|uncheck|attach|click)\s+-\s+(.*)$/i);
    if (field) {
      const label = field[1].replace(/\*+$/g, '').replace(/:$/, '').trim();
      const mapped = fieldForLabel(label);
      const next = values[normalize(label)] || (mapped && values[mapped]) || '';
      if (!next) return line;
      return `${field[1]} - ${field[2]} - ${next}`;
    }
    const step = line.match(/^(\s*\d+\.\s*)Select "([^"]*)" in the combobox labeled "([^"]+)"\s*$/i);
    if (step) {
      const mapped = fieldForLabel(step[3]);
      const next = values[normalize(step[3])] || (mapped && values[mapped]) || '';
      if (!next) return line;
      return `${step[1]}Select "${next}" in the combobox labeled "${step[3]}"`;
    }
    return line;
  }).join('\n');
}

function applyAnswerDefaults(template) {
  return String(template || '').split('\n').map((line) => {
    const field = line.match(/^(.+?)\s+-\s+(fill|select|check|uncheck|attach|click)\s+-\s*(.*)$/i);
    if (!field) return line;
    const label = field[1];
    const value = String(field[3] || '').trim();
    if (value && !/\{\{hitl\}\}/i.test(value)) return line;
    return line;
  }).join('\n');
}

function extraFields(extras = {}) {
  return Object.fromEntries(Object.entries(extras).map(([key, value]) => [
    String(key).replace(/^profile\./, ''),
    value,
  ]));
}

function bindHitlAnswers(template, extras = {}) {
  const byLabel = new Map(Object.entries(extras).map(([key, value]) => [
    normalize(String(key).replace(/^profile\./, '')),
    value,
  ]));
  return String(template || '').split('\n').map((line) => {
    if (!/\{\{hitl\}\}/i.test(line)) return line;
    const match = line.match(/^(.+?)\s+-\s+/);
    const label = match?.[1]?.trim() || '';
    const value = extras[label]
      || extras[label.replace(/\*+$/, '').trim()]
      || byLabel.get(normalize(label))
      || extras.hitl
      || '';
    return line.replace(/\{\{hitl\}\}/gi, value);
  }).join('\n');
}

export function looksLikeLocation(value) {
  const text = String(value || '').trim();
  if (text.length < 4 || text.length > 80) return false;
  if (/^¿+$/i.test(text) || /^select/i.test(text)) return false;
  if (/,/.test(text) && /[A-Za-z]{3,}/.test(text)) return true;
  if (/\b(united states|usa|canada|india|united kingdom|\buk\b)\b/i.test(text)) return true;
  return /[A-Za-z]{3,}[\s-]+[A-Za-z]{2,}/.test(text);
}

export function countryFromLocation(location) {
  const text = String(location || '');
  if (/united states|usa|\bu\.s\.a?\b/i.test(text)) return 'United States of America';
  if (/\bcanada\b/i.test(text)) return 'Canada';
  if (/\bindia\b/i.test(text)) return 'India';
  if (/united kingdom|\buk\b|england/i.test(text)) return 'United Kingdom';
  return '';
}

function boolYesNo(value) {
  if (value === true || /^(yes|true)$/i.test(String(value))) return 'Yes';
  if (value === false || /^(no|false)$/i.test(String(value))) return 'No';
  return '';
}
