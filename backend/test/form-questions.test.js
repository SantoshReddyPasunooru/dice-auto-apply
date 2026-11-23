import assert from 'node:assert/strict';
import test from 'node:test';
import { answerFor, bindQuestions, extractQuestions, remainingRequired, valuesByLabel } from '../src/services/formQuestions.js';

const SNAPSHOT = `
- textbox "First Name" [ref=e120]
- generic [ref=e119]: First Name*
- textbox "Last Name" [ref=e125]
- generic [ref=e124]: Last Name*
- textbox "Preferred First Name" [ref=e130]
- generic [ref=e129]: Preferred First Name*
- textbox "Email" [ref=e135]
- generic [ref=e134]: Email*
- generic [ref=e149]: United States of America
- combobox "Country" [ref=e150]
- generic [ref=e142]: Country*
- textbox "Phone" [ref=e159]
- generic [ref=e158]: Phone*
- generic [ref=e161]: Resume/CV*
- generic [ref=e178]: Cover Letter
- textbox "How did you hear about this job?" [ref=e200]
- generic [ref=e199]: How did you hear about this job?*
- combobox "Are you currently eligible to work legally in the United States of America?" [expanded] [ref=e210]
  - option "Yes" [ref=e410]
  - option "No" [ref=e411]
- generic [ref=e204]: Are you currently eligible to work legally in the United States of America?*
- textbox "LinkedIn Profile" [ref=e276]
- generic [ref=e275]: LinkedIn Profile*
- button "Apply" [ref=e19]
- button "Submit application" [ref=e388]
- button "Attach" [ref=e167]
`;

const PROFILE = {
  name: 'Santosh Reddy Pasunooru',
  email: 'santoshreddypasu@gmail.com',
  phone: '704-726-8793',
  linkedin_url: 'https://www.linkedin.com/in/santoshreddypas/',
  default_resume: '/tmp/SANTOSHREDDYP_RESUME.docx',
  needs_sponsorship: true,
  work_auth: 'OPT',
  work_eligible: 'Yes',
};

test('extractQuestions reads required form fields and skips chrome', () => {
  const questions = extractQuestions(SNAPSHOT);
  const labels = questions.map((row) => row.label);
  assert.ok(labels.includes('First Name'));
  assert.ok(labels.includes('Resume/CV'));
  assert.ok(labels.includes('How did you hear about this job?'));
  assert.equal(labels.includes('Apply'), false);
  assert.equal(labels.includes('Submit application'), false);
  assert.equal(labels.includes('Attach'), false);
  assert.equal(labels.includes('Cover Letter'), false);
  assert.equal(questions.find((row) => row.label === 'First Name').ref, 'e120');
  assert.equal(questions.find((row) => row.label === 'Resume/CV').role, 'upload');
  assert.deepEqual(
    questions.find((row) => row.label === 'Are you currently eligible to work legally in the United States of America?').options,
    ['Yes', 'No'],
  );
  assert.deepEqual(questions.find((row) => row.label === 'Country').options, ['United States of America']);
  assert.equal(valuesByLabel(SNAPSHOT).Country, 'United States of America');
  const remaining = remainingRequired(SNAPSHOT).map((row) => row.label);
  assert.ok(remaining.includes('First Name'));
  assert.ok(remaining.includes('Resume/CV'));
  assert.equal(remaining.includes('Country'), false);
});

// Confirmed live (Dayforce/Accuity): this ATS's own "generic" label nodes carry their OWN
// accessible name before the ref -- `generic "Email Address" [ref=e679]: Email Address *`
// -- unlike the bare `generic [ref=...]: Label*` shape the fixture above uses. Every
// required field on a "Personal Information" section silently went undetected as required
// because of this: not because the field had no asterisk, but because extractQuestions
// never recognized this line as a starred label at all, so the job got marked "ready for
// review" while Email, First Name, Last Name, and others sat genuinely empty.
test('extractQuestions recognizes a required label even when its "generic" node carries its own accessible name (Dayforce)', () => {
  const snapshot = `
- textbox "Email Address *" [ref=e683]
- generic "Email Address" [ref=e679]: Email Address *
- textbox "First Name *" [ref=e702]
- generic "First Name" [ref=e698]: First Name *
`;
  const questions = extractQuestions(snapshot);
  const emailAddress = questions.find((row) => row.label === 'Email Address');
  assert.ok(emailAddress, 'should recognize "Email Address" as a question at all');
  assert.equal(emailAddress.required, true, 'should recognize it as required, not just present');
  const remaining = remainingRequired(snapshot).map((row) => row.label);
  assert.ok(remaining.includes('Email Address'), 'an empty required field like this must not be silently marked done');
  assert.ok(remaining.includes('First Name'));
});

// Confirmed live: several ATS sites never render the literal substring "Resume/CV" --
// Greenhouse's classic widget headlines it "Apply with a Resume", others say "Resume
// Upload" or just "Resume" -- so the upload question must still be recognized via the
// presence of an actual attach-trigger control, not that one specific phrase.
test('extractQuestions recognizes a resume upload question even without the literal "Resume/CV" wording', () => {
  const snapshot = `
- heading "Resume Upload" [ref=e1]
- text: Upload your resume to include it with your application
- button "Upload resume" [ref=e2]
- button "Submit" [ref=e99]
`.trim();
  const questions = extractQuestions(snapshot);
  const resume = questions.find((row) => row.label === 'Resume/CV');
  assert.ok(resume, 'should synthesize a resume question from the Upload resume button alone');
  assert.equal(resume.role, 'upload');
});

test('extractQuestions does not synthesize a resume question when there is truly no upload control', () => {
  const snapshot = `
- textbox "First Name" [ref=e1]
- button "Submit" [ref=e99]
`.trim();
  const questions = extractQuestions(snapshot);
  assert.equal(questions.find((row) => row.label === 'Resume/CV'), undefined);
});

test('remainingRequired includes fields marked This field is required after a blocked submit', () => {
  const tree = `
- combobox "Gender" [ref=e2]: Select...
- generic [ref=e3]: This field is required.
- combobox "Are you Hispanic/Latino?" [ref=e5]
- generic [ref=e6]: This field is required.
- textbox "LinkedIn Profile" [ref=e8]
`;
  const remaining = remainingRequired(tree).map((row) => row.label);
  assert.ok(remaining.includes('Gender'));
  assert.ok(remaining.includes('Are you Hispanic/Latino?'));
  assert.equal(remaining.includes('LinkedIn Profile'), false);
});

// Confirmed live (Oracle Cloud HCM/Taleo, run 293): this ATS puts the asterisk in a separate
// nested CHILD line two levels below the label -- `generic "Email Address": generic
// [aria-hidden]: "*"` -- which no single-line regex can associate back to the control. But the
// control marks itself [invalid] directly and renders a sibling alert with its own per-field
// phrasing ("The Email Address field is required.", not the generic "This field is required."),
// so remainingRequired must catch it through those signals instead of asterisk placement.
// Confirmed live (SmartRecruiters, run 323): the SAME [invalid]-plus-alert signal
// used for Oracle independently catches this page too, even though every per-field
// error message here reads completely differently again ("Please provide your first
// name", "Please fill in this field.", neither containing "field is required" at all)
// -- no further phrasing widening was needed. The one real gap was role coverage: a
// long required consent checkbox also carries [invalid] on its own control line, but
// "checkbox" was missing from this function's control-role alternation, so it alone
// stayed invisible while First/Last name and Email were already caught correctly.
test('remainingRequired flags an [invalid] checkbox, not just [invalid] textboxes (SmartRecruiters)', () => {
  const tree = `
- generic: First name*
- textbox "First name" [invalid] [ref=e89]:
  - /placeholder: ""
- paragraph [ref=e367]:
  - alert [ref=e372]:
    - generic [ref=e373]: Please provide your first name
- checkbox "I consent to data processing." [invalid] [ref=e340] [cursor=pointer]
- paragraph [ref=e396]:
  - alert [ref=e401]:
    - generic [ref=e402]: Please fill in this field.
`;
  const remaining = remainingRequired(tree).map((row) => row.label);
  assert.ok(remaining.includes('First name'));
  assert.ok(remaining.includes('I consent to data processing.'), 'an [invalid] checkbox must be flagged, not just [invalid] textboxes');
});

test('remainingRequired flags Oracle-style [invalid] controls with field-specific alert text', () => {
  const tree = `
- generic "Email Address" [ref=f4e374]:
  - generic [aria-hidden] [ref=f4e376]: "*"
- generic [ref=f4e377]:
  - textbox "Email Address" [active] [invalid] [ref=f4e378]
  - alert [ref=f4e379]: The Email Address field is required.
- textbox "First Name" [ref=e1]
`;
  const remaining = remainingRequired(tree).map((row) => row.label);
  assert.ok(remaining.includes('Email Address'), 'an [invalid] control must be flagged even without a generic "This field is required." alert');
  assert.equal(remaining.includes('First Name'), false);
});

// Confirmed live (Lever, run 306): three distinct gaps compounded on the same page.
// (1) Lever's required marker is "✱" (HEAVY ASTERISK), a different Unicode glyph than
// the ASCII "*" every regex in this file otherwise expects -- so a textbox's own
// accessible name literally reads `"Full name ✱"` and cleanLabel left the glyph stuck
// on the end of the label. (2) The marker for "Resume/CV" and for each radio-group
// question lives on its own sibling line (`text: Resume/CV` then a separate
// `generic [ref=...]: ✱`), not appended to the label text at all. (3) The two
// "Are you legally authorized..." / "...require sponsorship..." questions are a plain
// radio group -- `radio "Yes"` / `radio "No"` -- which extractQuestions never looked
// for, so a genuinely unanswered required radio question (neither option [checked])
// was invisible to remainingRequired no matter how the asterisk was handled.
test('extractQuestions and remainingRequired handle Lever\'s "✱" glyph, sibling-line markers, and radio groups', () => {
  const tree = `
- generic [ref=e30]:
  - text: Resume/CV
  - generic [ref=e31]: ✱
- generic [ref=e32]:
  - generic [ref=e170]: Santosh Reddy Pasunooru_Resume.docx
  - button "Resume/CV ✱ Santosh Reddy Pasunooru_Resume.docx Success!" [ref=e171]
- generic [ref=e40]:
  - text: Full name
  - generic [ref=e41]: ✱
- textbox "Full name ✱" [ref=e43]: Santosh Reddy Pasunooru
- generic [ref=e103]:
  - text: Are you legally authorized to work in the United States for our Company?
  - generic [ref=e104]: ✱
- list [ref=e106]:
  - listitem [ref=e107]:
    - generic [ref=e108]:
      - radio "Yes" [ref=e109]
      - generic [ref=e110]: "Yes"
  - listitem [ref=e111]:
    - generic [ref=e112]:
      - radio "No" [ref=e113]
      - generic [ref=e114]: "No"
- generic [ref=e118]:
  - text: Do you now, or will you in the future, require sponsorship for employment visa status (e.g., H-1B visa status, etc.) to work legally for our Company in the United States?
  - generic [ref=e119]: ✱
- list [ref=e121]:
  - listitem [ref=e122]:
    - generic [ref=e123]:
      - radio "Yes" [ref=e124]
      - generic [ref=e125]: "Yes"
  - listitem [ref=e126]:
    - generic [ref=e127]:
      - radio "No" [ref=e128]
      - generic [ref=e129]: "No"
- heading "U.S. Equal Employment Opportunity information" [level=4] [ref=e132]
`;
  const questions = extractQuestions(tree);
  const fullName = questions.find((row) => row.label === 'Full name');
  assert.ok(fullName, 'the "✱" glyph must not leak into the cleaned label');
  assert.equal(fullName.required, true);

  const authorized = questions.find((row) => row.label === 'Are you legally authorized to work in the United States for our Company?');
  assert.ok(authorized, 'a plain radio-group question must be recognized as a question at all');
  assert.equal(authorized.role, 'radio');
  assert.equal(authorized.required, true);
  assert.deepEqual(authorized.options, ['Yes', 'No']);
  assert.equal(authorized.answered, false, 'neither radio carries [checked] on this page');

  const sponsorship = questions.find((row) => row.label.startsWith('Do you now, or will you in the future, require sponsorship'));
  assert.ok(sponsorship);
  assert.equal(sponsorship.role, 'radio');
  assert.equal(sponsorship.required, true);

  const remaining = remainingRequired(tree).map((row) => row.label);
  assert.ok(remaining.includes('Are you legally authorized to work in the United States for our Company?'), 'an unanswered required radio group must not be silently marked done');
  assert.ok(remaining.some((label) => label.startsWith('Do you now, or will you in the future, require sponsorship')));
  assert.equal(remaining.includes('Resume/CV'), false, 'a resume already attached via a "generic" filename node (not "paragraph") must count as uploaded');
});

test('remainingRequired flags a field via its field-specific alert text alone, without [invalid]', () => {
  const tree = `
- combobox "Country" [ref=e2]: Select...
- alert [ref=e3]: The Country field is required.
- textbox "LinkedIn Profile" [ref=e8]
`;
  const remaining = remainingRequired(tree).map((row) => row.label);
  assert.ok(remaining.includes('Country'));
  assert.equal(remaining.includes('LinkedIn Profile'), false);
});

test('answerFor maps profile fields and leaves unknown questions empty', () => {
  assert.equal(answerFor('First Name*', PROFILE), 'Santosh');
  assert.equal(answerFor('Last Name*', PROFILE), 'Reddy Pasunooru');
  assert.equal(answerFor('Email*', PROFILE), 'santoshreddypasu@gmail.com');
  assert.equal(answerFor('LinkedIn Profile*', PROFILE), 'https://www.linkedin.com/in/santoshreddypas/');
  assert.equal(answerFor('Country*', PROFILE), 'United States');
  assert.equal(answerFor('Are you currently eligible to work legally in the United States of America?*', PROFILE), 'Yes');
  assert.equal(answerFor('How did you hear about this job?*', PROFILE), '');
});

test('bindQuestions marks missing profile answers as needed', () => {
  const bound = bindQuestions(extractQuestions(SNAPSHOT), PROFILE);
  const first = bound.find((row) => row.label === 'First Name');
  const hear = bound.find((row) => row.label === 'How did you hear about this job?');
  const resume = bound.find((row) => row.label === 'Resume/CV');
  assert.equal(first.source, 'profile');
  assert.equal(first.value, 'Santosh');
  assert.equal(hear.source, 'needed');
  assert.equal(hear.value, '');
  assert.equal(resume.source, 'profile');
  assert.equal(resume.value, '/tmp/SANTOSHREDDYP_RESUME.docx');
});
