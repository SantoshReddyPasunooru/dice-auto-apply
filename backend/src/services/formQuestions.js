import { runCli, waitForForm, findAttachButton } from './playbookFill.js';

const SKIP = /^(apply|autofill|create alert|submit|submit application|attach|dropbox|enter manually|toggle flyout|back to jobs|cover letter)$/i;

export function valuesByLabel(tree) {
  const map = {};
  let pendingGeneric = '';
  for (const line of String(tree || '').split('\n')) {
    const combo = line.match(/combobox "([^"]+)"/);
    if (combo) {
      const label = cleanLabel(combo[1]);
      const suffix = line.match(/\]:\s*(.+)\s*$/);
      const value = usableFieldValue(suffix?.[1] || pendingGeneric, label);
      if (value) map[label] = value;
      pendingGeneric = '';
      continue;
    }
    const box = line.match(/(textbox|searchbox) "([^"]+)"[^\n]*?(?::\s*(.+))?$/);
    if (box) {
      const value = usableFieldValue(box[3], box[2]);
      if (value) map[cleanLabel(box[2])] = value;
      pendingGeneric = '';
      continue;
    }
    // Dayforce's own "generic" label nodes carry their OWN accessible name before the
    // ref -- e.g. `generic "Email Address" [ref=e679]: Email Address *` -- which a bare
    // "generic [ref=...]:" pattern never matches at all (see extractQuestions' starred
    // regex for the fuller story on this same shape).
    const generic = line.match(/generic(?:\s+"[^"]*")?\s*\[[^\]]+\]:\s*(.+)$/);
    if (generic) {
      pendingGeneric = String(generic[1] || '').replace(/^"|"$/g, '').trim();
      continue;
    }
    if (/(textbox|checkbox|button|heading) "/.test(line)) pendingGeneric = '';
  }
  return map;
}

function usableFieldValue(value, label) {
  const text = String(value || '').trim().replace(/^"|"$/g, '');
  if (!text || /^select\.?\.?\.?$/i.test(text) || /\*$/.test(text)) return '';
  if (/this field is required/i.test(text)) return '';
  if (cleanLabel(text).toLowerCase() === cleanLabel(label).toLowerCase()) return '';
  return text;
}

export function optionsByLabel(tree) {
  const map = {};
  let current = '';
  let pendingGeneric = '';
  for (const line of String(tree || '').split('\n')) {
    const combo = line.match(/combobox "([^"]+)"/);
    if (combo) {
      current = cleanLabel(combo[1]);
      map[current] ||= [];
      addOption(map, current, pendingGeneric);
      pendingGeneric = '';
      continue;
    }
    const option = line.match(/option "([^"]+)"/);
    if (option && current) {
      addOption(map, current, option[1]);
      continue;
    }
    // Dayforce's own "generic" label nodes carry their OWN accessible name before the
    // ref -- e.g. `generic "Email Address" [ref=e679]: Email Address *` -- which a bare
    // "generic [ref=...]:" pattern never matches at all (see extractQuestions' starred
    // regex for the fuller story on this same shape).
    const generic = line.match(/generic(?:\s+"[^"]*")?\s*\[[^\]]+\]:\s*(.+)$/);
    if (generic) {
      pendingGeneric = String(generic[1] || '').replace(/^"|"$/g, '').trim();
      if (current && /^\s{2,}- /.test(line)) addOption(map, current, pendingGeneric);
      continue;
    }
    if (/(textbox|checkbox|button|heading) "/.test(line)) {
      current = '';
      pendingGeneric = '';
    }
  }
  return map;
}

function addOption(map, label, value) {
  const text = String(value || '').trim();
  if (!label || !text || /^select\.?\.?\.?$/i.test(text) || /\*$/.test(text)) return;
  if (cleanLabel(text).toLowerCase() === String(label || '').toLowerCase()) return;
  if (text.length > 80) return;
  map[label] ||= [];
  if (!map[label].includes(text)) map[label].push(text);
}

// A successful attach leaves no textbox/combobox value for valuesByLabel to find --
// the group just gets a sibling node naming the uploaded file (e.g. "Resume.docx")
// next to the Attach button(s). Without this, remainingRequired keeps flagging an
// already-attached Resume/CV field as empty forever, since nothing it checks ever
// reports a value for an upload-type field. Confirmed live (Lever): that sibling
// node isn't always a "paragraph" -- Lever renders it as a plain "generic" node
// (`generic [ref=e170]: Santosh Reddy Pasunooru_Resume.docx`) next to a button whose
// own name says "Success!" -- so a successfully-attached resume on Lever kept getting
// reported as still missing on every re-scan.
function hasUploadedFile(tree) {
  return /(?:paragraph|generic) \[[^\]]+\]:\s*[^\n]+\.(pdf|docx?|rtf|txt)\s*$/im.test(String(tree || ''));
}

export function remainingRequired(tree) {
  const values = valuesByLabel(tree);
  const uploaded = hasUploadedFile(tree);
  const seen = new Set();
  const remaining = [];
  for (const row of [
    ...extractQuestions(tree).filter((item) => item.required),
    ...remainingFromValidation(tree),
  ]) {
    const key = normalize(row.label);
    if (!key || seen.has(key)) continue;
    if (row.role === 'upload' && uploaded) continue;
    if (row.role === 'radio' && row.answered) continue;
    if (row.role !== 'radio' && usableFieldValue(values[row.label] || values[cleanLabel(row.label)], row.label)) continue;
    seen.add(key);
    remaining.push(row);
  }
  return remaining;
}

// Confirmed live (Oracle Cloud HCM/Taleo): this field's own asterisk lives in a separate,
// nested CHILD node two levels under its label -- `generic "Email Address": generic
// [aria-hidden]: "*"` -- not on the same line as the label at all, which no single-line
// regex (however widened) can associate back to the right control. But the SAME field also
// marks itself [invalid] directly on its own control line, and renders an explicit
// `alert: The Email Address field is required.` sibling -- both far more reliable signals
// than parsing asterisk placement, and neither depends on it. The error text itself also
// wasn't the generic "This field is required." the old regex looked for; "The Email
// Address field is required." is Oracle's own per-field phrasing -- broadened to match
// either. Confirmed live (SmartRecruiters, run 323): the exact same [invalid]-on-the-
// control signal independently also catches a page where EVERY per-field error reads
// completely differently again ("Please provide your first name", "Please fill in this
// field.", neither containing "field is required" at all) -- the [invalid] attribute
// needed no further widening to cover it. The one gap there was role coverage: a long
// required consent checkbox also carries [invalid] but "checkbox" wasn't in this
// function's control-role alternation, so it alone stayed invisible.
export function remainingFromValidation(tree) {
  const remaining = [];
  let lastControl = null;
  for (const line of String(tree || '').split('\n')) {
    const control = line.match(/(textbox|combobox|searchbox|checkbox) "([^"]+)"/);
    if (control) {
      lastControl = {
        role: control[1],
        label: cleanLabel(control[2]),
        required: true,
        options: [],
      };
      // A control already marked invalid by the page itself needs attention regardless of
      // whether a separate alert line follows it -- flag it immediately rather than relying
      // on finding one.
      if (/\[invalid\]/.test(line)) {
        remaining.push(lastControl);
        lastControl = null;
      }
      continue;
    }
    if (/\bfield is required\b/i.test(line) && lastControl) {
      remaining.push(lastControl);
      lastControl = null;
    }
  }
  return remaining;
}

// Confirmed live (Lever): the required marker isn't always the ASCII "*" this file
// otherwise assumes -- Lever renders a visually-similar but distinct Unicode glyph,
// "✱" (HEAVY ASTERISK), AND puts it on its own sibling line rather than appended
// to the label text -- `text: Resume/CV` followed by a separate `generic [ref=...]: ✱`
// line, with the same shape again on each radio-group question's own label line (see
// siblingMarkerStarred below). Neither the ASCII-only character class nor the
// same-line-only regex below could ever catch this: every Lever-required field looked
// unstarred, so remainingRequired would call the form done even with these fields
// genuinely empty.
const REQUIRED_MARK = '*✱';

function isAsteriskOnly(text) {
  return new RegExp(`^[${REQUIRED_MARK}]$`).test(String(text || '').trim());
}

// Walks the tree sequentially (order matters here, unlike the same-line regex below)
// looking for a label line immediately -- or nearly immediately -- followed by a
// sibling line whose ENTIRE text is just the marker glyph on its own, and attributes
// that marker back to the most recently seen label line.
function siblingMarkerStarred(tree) {
  const labels = [];
  let lastLabel = '';
  for (const line of String(tree || '').split('\n')) {
    const text = line.match(/(?:text|generic(?:\s+"[^"]*")?\s*\[[^\]]+\]):\s*(.+)$/);
    if (text) {
      const captured = String(text[1] || '').replace(/^"|"$/g, '').trim();
      if (isAsteriskOnly(captured)) {
        if (lastLabel) labels.push(lastLabel);
        lastLabel = '';
      } else {
        lastLabel = captured;
      }
      continue;
    }
    if (/(textbox|checkbox|button|heading|radio) "/.test(line)) lastLabel = '';
  }
  return labels;
}

// Confirmed live (Lever): required work-authorization/sponsorship questions are
// rendered as a plain radio group -- `radio "Yes" [ref=...]` / `radio "No" [ref=...]`
// -- which extractQuestions never looked for at all (only textbox/combobox/checkbox),
// so these questions were completely invisible to the scanner regardless of asterisk
// handling: a genuinely unanswered required radio question (neither option marked
// [checked]) never showed up in remainingRequired, not even as a false "not required."
// The group's own question text is a preceding sibling label line, same shape as
// siblingMarkerStarred above -- not the radio's own accessible name ("Yes"/"No").
function extractRadioGroups(tree) {
  const groups = [];
  let pendingLabel = '';
  let lastRadioName = '';
  let current = null;
  const flush = () => {
    if (current && current.options.length) groups.push(current);
    current = null;
  };
  for (const line of String(tree || '').split('\n')) {
    const radio = line.match(/radio "([^"]+)"/);
    if (radio) {
      if (!current) current = { label: pendingLabel, options: [], answered: false, ref: '' };
      current.options.push(radio[1]);
      if (/\[checked\]/.test(line)) current.answered = true;
      if (!current.ref) current.ref = (line.match(/\[ref=([^\]]+)\]/) || [])[1] || '';
      lastRadioName = radio[1];
      continue;
    }
    const text = line.match(/(?:text|generic(?:\s+"[^"]*")?\s*\[[^\]]+\]):\s*(.+)$/);
    if (text) {
      const captured = String(text[1] || '').replace(/^"|"$/g, '').trim();
      // Each option's own visible text gets echoed on a sibling line right after its
      // "radio" line (`radio "Yes" [ref=...]` then `generic [ref=...]: "Yes"`) -- not a
      // new question label. Without skipping this, each option would wrongly end the
      // group and start a new, bogus one-option group named after the option itself.
      if (captured && captured.toLowerCase() === lastRadioName.toLowerCase()) continue;
      if (!isAsteriskOnly(captured)) {
        flush();
        pendingLabel = captured;
      }
      continue;
    }
    if (/(checkbox|button|heading) "/.test(line)) {
      flush();
      pendingLabel = '';
      lastRadioName = '';
    }
  }
  flush();
  return groups.filter((group) => group.label && isFieldLabel(group.label));
}

export function extractQuestions(tree) {
  const options = optionsByLabel(tree);
  // Greenhouse/Lever-style forms mark a required label on a bare "generic [ref=...]"
  // node; Taleo (and others) render the exact same "Label*" text as a plain
  // "text:" node instead, with no ref at all. Dayforce's own "generic" label nodes
  // additionally carry their OWN accessible name before the ref -- e.g.
  // `generic "Email Address" [ref=e679]: Email Address *` -- which the original
  // bare-"generic [ref=...]" pattern never matched at all (confirmed live: every
  // required field on a Dayforce "Personal Information" section silently went
  // undetected as required, because this line was invisible to this regex --
  // not because the field had no asterisk, but because extractQuestions never
  // saw it as a starred label in the first place). Match either shape, but only
  // the plain "text:" shape also appears on instructional copy like "Fields
  // marked with a red asterisk (*) are required." -- the (?<!\() excludes a
  // footnote-style "(*)" so that line isn't mistaken for a field label.
  const starred = [
    ...[...String(tree || '').matchAll(new RegExp(`(?:generic(?:\\s+"[^"]*")?\\s*\\[[^\\]]+\\]|text):\\s*([A-Za-z].{0,500}?(?<!\\()[${REQUIRED_MARK}])`, 'g'))]
      .map((match) => cleanLabel(match[1])),
    ...siblingMarkerStarred(tree),
  ].filter((label) => isFieldLabel(label));
  const controls = [...String(tree || '').matchAll(/(textbox|combobox|checkbox) "([^"]*)"[^\n]*\[ref=([^\]]+)\]/g)]
    .map((match) => ({
      role: match[1],
      label: cleanLabel(match[2]),
      ref: match[3],
      required: starred.some((label) => sameLabel(label, match[2])),
      options: options[cleanLabel(match[2])] || [],
    }))
    .filter((row) => isFieldLabel(row.label));

  const questions = [];
  const seen = new Set();
  for (const control of controls) {
    const key = normalize(control.label);
    if (seen.has(key)) continue;
    seen.add(key);
    questions.push(control);
  }
  for (const group of extractRadioGroups(tree)) {
    const key = normalize(group.label);
    if (seen.has(key)) continue;
    seen.add(key);
    questions.push({
      label: cleanLabel(group.label),
      role: 'radio',
      ref: group.ref,
      required: starred.some((label) => sameLabel(label, group.label)),
      options: group.options,
      answered: group.answered,
    });
  }
  for (const label of starred) {
    const key = normalize(label);
    if (seen.has(key) || !isFieldLabel(label)) continue;
    seen.add(key);
    questions.push({
      label,
      role: /resume|cv/i.test(label) ? 'upload' : 'text',
      ref: '',
      required: true,
      options: options[label] || [],
    });
  }
  // The literal substring "Resume/CV" only covers one of many real phrasings ("Apply
  // with a Resume", "Resume Upload", a bare "Resume" heading, ...) -- rather than list
  // every wording a site might use, fall back to whether there's actually an upload
  // trigger control findAttachButton (and therefore the fill step) would recognize.
  // Asking about a field we could never click anyway would just produce a silently
  // unfillable question.
  if (![...seen].some((key) => key.includes('resume')) && (findAttachButton(tree) || /Resume\/CV/i.test(tree))) {
    questions.push({ label: 'Resume/CV', role: 'upload', ref: '', required: true });
  }
  return questions;
}

function isFieldLabel(label) {
  if (!label || SKIP.test(label)) return false;
  if (/paragraph \[|group "|generic \[|we believe|financial progress/i.test(label)) return false;
  return label.length <= 500;
}

export function answerFor(label, profile = {}) {
  const text = String(label || '').toLowerCase();
  const parts = String(profile.name || '').trim().split(/\s+/);
  const first = parts[0] || '';
  const last = parts.slice(1).join(' ');
  // Confirmed live (Jobgether, on Lever): a bare "Full name" field -- one combined box,
  // not split First/Last like every other case here -- matched none of these rules and
  // fell all the way through to the LLM gap-answer path on every single run, which
  // returned the literal string "Not specified" at zero confidence instead of ever
  // actually knowing the person's own name. That bad answer then got cached and reused on
  // every later job needing this exact field, for any company. The person's full name is
  // never actually unknown -- it's the one piece of profile data every question on this
  // page already derives first and last from two lines up -- so answer it directly instead
  // of ever letting this become a "gap" at all.
  if (/full.?name|^name\b|your name/i.test(text) && !/first|last|given|family|surname|preferred|user/i.test(text)) return profile.name || '';
  if (/first.?name|given.?name|preferred first/i.test(text)) return first;
  if (/last.?name|family.?name|surname/i.test(text)) return last;
  if (/email/i.test(text) && !/school|college|univers/i.test(text)) return profile.email || '';
  if (/phone|mobile|cell|tel/i.test(text)) return profile.phone || '';
  if (/linkedin/i.test(text)) return profile.linkedin_url || '';
  if (/github/i.test(text)) return profile.github_url || '';
  if (/resume|cv/i.test(text)) return profile.default_resume || profile.resume_path || '';
  if (/authorized.*(work|us)|eligible.*(work|us)|legally.*work/i.test(text)) {
    return profile.work_eligible || '';
  }
  if (/require.*sponsor|need.*sponsor|visa.*sponsor|immigration support/i.test(text)) {
    return profile.needs_sponsorship ? 'Yes' : (profile.needs_sponsorship === false ? 'No' : '');
  }
  if (/^country[\s*:]*$|country of residence|your country of residence/i.test(text)) return 'United States';
  if (/veteran/i.test(text)) return profile.veteran_status || 'I am not a protected veteran';
  if (/disabilit/i.test(text)) return profile.disability_status || 'I do not have a disability';
  if (/\bgender\b/i.test(text)) return profile.gender || '';
  if (/\brace\b|ethnicity/i.test(text)) return profile.race || '';
  if (/current.*title|job.*title/i.test(text)) return profile.current_title || '';
  if (/location|city/i.test(text) && !/job is located/i.test(text)) return profile.location || '';
  return '';
}

export function bindQuestions(questions, profile) {
  return (questions || []).map((question) => {
    const value = question.role === 'upload'
      ? (profile.default_resume || profile.resume_path || '')
      : answerFor(question.label, profile);
    return {
      ...question,
      value,
      source: value ? 'profile' : 'needed',
    };
  });
}

export function discoverQuestions({ session, profile, run = runCli }) {
  return bindQuestions(extractQuestions(waitForForm(run, session)), profile);
}

export function questionsFromThread(thread) {
  if (Array.isArray(thread?.questions)) return thread.questions;
  try {
    return JSON.parse(thread?.questions_json || '[]');
  } catch {
    return [];
  }
}

export function playbookFromQuestions(job, questions) {
  const lines = [
    `# Apply: ${job.job_title || ''} at ${job.company || ''}`,
    '',
    `1. Open the URL - ${job.job_url || ''}`,
    '2. Scroll to the application form',
    '3. Fill these details',
  ];
  for (const question of questions || []) {
    if (!question.value) continue;
    if (question.role === 'upload') {
      lines.push(`${question.label} - attach - ${question.value}`);
    } else {
      lines.push(`${question.label} - ${question.value}`);
    }
  }
  lines.push('4. Submit the application and save the screenshot', '');
  return lines.join('\n');
}

function cleanLabel(value) {
  return String(value || '').replace(/[*✱]+$/g, '').replace(/:$/, '').replace(/\s+/g, ' ').trim();
}

function sameLabel(left, right) {
  return normalize(left) === normalize(right) || normalize(left).includes(normalize(right)) || normalize(right).includes(normalize(left));
}

function normalize(value) {
  return cleanLabel(value).toLowerCase();
}
