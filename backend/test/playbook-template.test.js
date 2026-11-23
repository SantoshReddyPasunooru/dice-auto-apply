import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  bindPlaybook,
  draftPlaybook,
  hitlQuestions,
  missingBindings,
  placeholderFor,
  questionsFromForm,
  renderTemplate,
  templatizeQuestions,
} from '../src/services/playbookTemplate.js';

const TEACHER = {
  name: 'Santosh Reddy',
  email: 'santosh@example.com',
  phone: '704-726-8793',
  linkedin_url: 'https://www.linkedin.com/in/santoshreddypa/',
  default_resume: '/tmp/SANTOSHREDDYP_RESUME.docx',
  gender: 'Male',
  needs_sponsorship: true,
};

const OTHER = {
  name: 'Other User',
  email: 'other@example.com',
  phone: '555-0101',
  linkedin_url: 'https://www.linkedin.com/in/other/',
  default_resume: '/tmp/other.docx',
  gender: 'Female',
  needs_sponsorship: false,
};

test('placeholderFor binds matching profile values and keeps job constants literal', () => {
  assert.equal(placeholderFor('First Name*', 'Santosh', TEACHER), '{{profile.first_name}}');
  assert.equal(placeholderFor('Last Name*', 'Pasunooru', TEACHER), '{{profile.last_name}}');
  assert.equal(placeholderFor('Email*', 'santosh@example.com', TEACHER), '{{profile.email}}');
  assert.equal(placeholderFor('Resume/CV*', '/tmp/SANTOSHREDDYP_RESUME.docx', TEACHER), '{{profile.default_resume}}');
  assert.equal(placeholderFor('How did you hear about this job?*', 'LinkedIn', TEACHER), '{{profile.how_did_you_hear}}');
});

// Confirmed live: Workday's CC-305 voluntary disability self-identification form asks
// for a bare "Name" (a signature field, distinct from First/Last Name) -- previously
// unmapped, so it was always left blank and needed manual completion every time.
test('a bare "Name" label maps to the customer\'s full name, distinct from First/Last Name', () => {
  assert.equal(placeholderFor('Name*', 'Santosh Reddy', TEACHER), '{{profile.name}}');
  assert.equal(placeholderFor('Name', 'Santosh Reddy', TEACHER), '{{profile.name}}');
  // A qualified "Name" field (company/school/etc.) must not be swept into this.
  assert.notEqual(placeholderFor('Company Name*', 'Acme', TEACHER), '{{profile.name}}');
});

test('templatizeQuestions and renderTemplate write a start-to-end playbook', () => {
  const questions = templatizeQuestions([
    { label: 'First Name*', value: 'Santosh', role: 'textbox' },
    { label: 'Email*', value: 'santosh@example.com', role: 'textbox' },
    { label: 'How did you hear about this job?*', value: 'LinkedIn', role: 'textbox' },
    { label: 'Resume/CV*', value: '/tmp/SANTOSHREDDYP_RESUME.docx', role: 'upload' },
  ], TEACHER);
  const playbook = renderTemplate({
    job: {
      job_title: 'Software Engineer, Infrastructure',
      company: 'Chime',
      job_url: 'https://job-boards.greenhouse.io/embed/job_app?for=chime&token=8616359002',
    },
    questions,
  });
  assert.match(playbook, /Open the URL - https:\/\/job-boards.greenhouse.io/);
  assert.match(playbook, /First Name\* - fill - \{\{profile.first_name\}\}/);
  assert.match(playbook, /Email\* - fill - \{\{profile.email\}\}/);
  assert.match(playbook, /How did you hear about this job\?.* - fill - \{\{profile.how_did_you_hear\}\}/);
  assert.match(playbook, /Resume\/CV\* - attach - \{\{profile.default_resume\}\}/);
  assert.match(playbook, /Find each field by its exact label/);
  assert.match(playbook, /playwright-cli open/);
  assert.match(playbook, /Submit application/);
  assert.equal(playbook.includes('Santosh'), false);
  assert.equal(playbook.includes('santosh@example.com'), false);
});

test('draftPlaybook lists every question with an empty answer slot', () => {
  const drafted = draftPlaybook({
    job: {
      job_title: 'Senior Machine Learning Engineer',
      company: 'Quinstreet',
      job_url: 'https://job-boards.greenhouse.io/embed/job_app?for=quinstreet&token=1',
    },
    snapshot: [
      '- generic [ref=e0]: First Name*',
      '- textbox "First Name" [ref=e1]',
      '- generic [ref=e2]: Email*',
      '- textbox "Email" [ref=e3]',
      '- generic [ref=e4]: How did you hear about this job?*',
      '- textbox "How did you hear about this job?" [ref=e5]',
      '- generic [ref=e6]: Resume/CV*',
    ].join('\n'),
  });
  assert.ok(drafted.questions.some((row) => row.label === 'First Name' && row.value === ''));
  assert.ok(drafted.questions.some((row) => /hear about this job/i.test(row.label) && row.value === ''));
  assert.match(drafted.playbook, /First Name - fill -\s*$/m);
  assert.match(drafted.playbook, /How did you hear about this job\? - fill -\s*$/m);
  assert.match(drafted.playbook, /Resume\/CV - attach -\s*$/m);
});

test('questionsFromForm binds empty form labels to profile placeholders', () => {
  const questions = questionsFromForm({
    snapshot: [
      '- generic [ref=e1]: First Name*',
      '- textbox "First Name" [ref=e2]',
      '- generic [ref=e3]: Email*',
      '- textbox "Email" [ref=e4]',
      '- generic [ref=e5]: LinkedIn Profile*',
      '- textbox "LinkedIn Profile" [ref=e6]',
      '- generic [ref=e7]: Resume/CV*',
      '- button "Submit application" [ref=e8]',
    ].join('\n'),
    profile: TEACHER,
  });
  const first = questions.find((row) => /first name/i.test(row.label));
  const email = questions.find((row) => /^email/i.test(row.label));
  const linkedin = questions.find((row) => /linkedin/i.test(row.label));
  assert.equal(first.value, '{{profile.first_name}}');
  assert.equal(email.value, '{{profile.email}}');
  assert.equal(linkedin.value, '{{profile.linkedin_url}}');
});

test('questionsFromForm uses last-name placeholder and fixed demographic answers', () => {
  const questions = questionsFromForm({
    snapshot: [
      '- textbox "Last Name" [ref=e1]: Pasunooru',
      '- generic [ref=e2]: Last Name*',
      '- combobox "Do you acknowledge that this is a hybrid role based in San Francisco or New York and you will be required to come into the office four days a week?" [ref=e3]',
      '- generic [ref=e4]: Do you acknowledge that this is a hybrid role based in San Francisco or New York and you will be required to come into the office four days a week?*',
      '- combobox "I identify as:" [ref=e5]',
      '- generic [ref=e6]: I identify as:*',
      '- combobox "I identify my sexual orientation as:" [ref=e7]',
      '- generic [ref=e8]: I identify my sexual orientation as:*',
      '- combobox "I identify my gender as:" [ref=e9]',
      '- generic [ref=e10]: I identify my gender as:*',
    ].join('\n'),
    profile: TEACHER,
  });
  assert.equal(questions.find((row) => /last name/i.test(row.label)).value, '{{profile.last_name}}');
  assert.equal(questions.find((row) => /hybrid role/i.test(row.label)).value, 'Yes');
  assert.equal(questions.find((row) => /^i identify as/i.test(row.label) && !/gender|sexual/i.test(row.label)).value, 'Straight');
  assert.equal(questions.find((row) => /sexual orientation/i.test(row.label)).value, 'Heterosexual');
  assert.equal(questions.find((row) => /gender/i.test(row.label)).value, '{{profile.gender}}');
});

test('questionsFromForm binds work-eligibility and age to passport fields', () => {
  const questions = questionsFromForm({
    snapshot: [
      '- generic [ref=e1]: Are you eligible to work in the country for which this role is located?*',
      '- combobox "Are you eligible to work in the country for which this role is located (for example, as a citizen, permanent resident, or holder of a valid work visa)?" [ref=e2]',
      '- generic [ref=e3]: Are you at least 18 years or older?*',
      '- combobox "Are you at least 18 years or older?" [ref=e4]',
    ].join('\n'),
    profile: TEACHER,
  });
  assert.equal(questions.find((row) => /eligible to work/i.test(row.label)).value, '{{profile.work_eligible}}');
  assert.equal(questions.find((row) => /18 years/i.test(row.label)).value, '{{profile.over_18}}');
});

test('bindPlaybook reuses saved job answers for empty and HITL fields', () => {
  const template = [
    'Country - select - {{profile.country}}',
    'How did you hear about us? - select - ',
    'Have you previously worked for this organization - select - {{hitl}}',
  ].join('\n');
  const bound = bindPlaybook(template, { name: 'Other User', email: 'other@example.com' }, {
    country: 'United States of America',
    'How did you hear about us?': 'LinkedIn',
    'Have you previously worked for this organization': 'No',
  });
  assert.match(bound, /Country - select - United States of America/);
  assert.match(bound, /How did you hear about us\? - select - LinkedIn/);
  assert.match(bound, /Have you previously worked for this organization - select - No/);
  assert.equal(bound.includes('{{hitl}}'), false);
});

test('bindPlaybook fills country from location and skips typeahead junk', () => {
  const template = [
    'Country - select - {{profile.country}}',
    'Location (City) - select - {{profile.location}}',
    'Are you at least 18 years or older? - select - {{profile.over_18}}',
  ].join('\n');
  const bound = bindPlaybook(template, {
    name: 'Other User',
    location: 'Austin, Texas, United States',
    over_18: 'Yes',
  });
  assert.match(bound, /Country - select - United States of America/);
  assert.match(bound, /Location \(City\) - select - Austin, Texas, United States/);
  assert.match(bound, /Are you at least 18 years or older\? - select - Yes/);
  const junk = bindPlaybook(template, { name: 'Other User', location: 'asdsfdfdf' });
  assert.equal(junk.includes('asdsfdfdf'), false);
});

test('bindPlaybook renders different values for two profiles', () => {
  const template = [
    'First Name* - {{profile.first_name}}',
    'Email* - {{profile.email}}',
    'How did you hear about this job?* - LinkedIn',
    'Resume/CV* - attach - {{profile.default_resume}}',
  ].join('\n');
  const first = bindPlaybook(template, TEACHER);
  const second = bindPlaybook(template, OTHER);
  assert.match(first, /First Name\* - Santosh/);
  assert.match(first, /Email\* - santosh@example.com/);
  assert.match(second, /First Name\* - Other/);
  assert.match(second, /Email\* - other@example.com/);
  assert.match(first, /LinkedIn/);
  assert.notEqual(first, second);
});

test('bindPlaybook fills missing fields from human extras including {{hitl}}', () => {
  const template = [
    'First Name* - fill - {{profile.first_name}}',
    'Resume/CV* - attach - {{profile.default_resume}}',
    'How did you hear about this job?* - fill - {{hitl}}',
  ].join('\n');
  const bound = bindPlaybook(template, { name: 'Empty User', email: 'empty@example.com' }, {
    'profile.default_resume': '/tmp/empty.docx',
    'How did you hear about this job?*': 'LinkedIn',
  });
  assert.match(bound, /Resume\/CV\* - attach - \/tmp\/empty.docx/);
  assert.match(bound, /How did you hear about this job\?\* - fill - LinkedIn/);
  assert.equal(bound.includes('{{hitl}}'), false);
  assert.equal(bound.includes('{{profile.default_resume}}'), false);
});

test('bindPlaybook replaces a recorded select value from HITL extras', () => {
  const template = [
    'Country* - select - United States',
    '11. Select "United States" in the combobox labeled "Country"',
  ].join('\n');
  const bound = bindPlaybook(template, TEACHER, {
    Country: 'United States of America',
    'profile.country': 'United States of America',
  });
  assert.match(bound, /Country\* - select - United States of America/);
  assert.match(bound, /Select "United States of America" in the combobox labeled "Country"/);
  assert.equal(bound.includes('Country* - select - United States\n'), false);
});

test('missingBindings reports required profile placeholders that are empty', () => {
  const template = 'Resume/CV* - attach - {{profile.default_resume}}\nEmail* - {{profile.email}}';
  fs.writeFileSync('/tmp/a.docx', 'resume');
  assert.deepEqual(missingBindings(template, { email: 'a@b.com' }), ['profile.default_resume']);
  assert.deepEqual(missingBindings(template, { email: 'a@b.com', default_resume: '/tmp/a.docx' }), []);
});

test('missingBindings treats a resume folder as missing so HITL can fix it', () => {
  const template = 'Resume/CV* - attach - {{profile.default_resume}}';
  const folder = '/tmp/org-exp-folder-hitl';
  fs.mkdirSync(folder, { recursive: true });
  assert.deepEqual(
    missingBindings(template, { email: 'a@b.com', default_resume: folder }),
    ['profile.default_resume'],
  );
});

test('hitlQuestions lists only the job questions the profile cannot fill', () => {
  const template = [
    'First Name* - {{profile.first_name}}',
    'Email* - {{profile.email}}',
    'Resume/CV* - attach - {{profile.default_resume}}',
    'How did you hear about this job?* - LinkedIn',
  ].join('\n');
  const questions = hitlQuestions(template, { name: 'Empty User', email: 'empty@example.com' });
  assert.equal(questions.length, 1);
  assert.equal(questions[0].label, 'Resume/CV*');
  assert.equal(questions[0].key, 'profile.default_resume');
  assert.equal(questions[0].attach, true);
});
