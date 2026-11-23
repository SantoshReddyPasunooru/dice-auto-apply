import assert from 'node:assert/strict';
import test from 'node:test';

const {
  extractPostingFromSnapshot,
  relatedPostingUrl,
  pickGateButton,
  pickApplyButton,
} = await import('../src/services/jobFieldReader.js');

const LISTING = `
- heading "Technical Content Engineer, Cloud Native" [level=1] [ref=e11]
- paragraph [ref=e37]: Clumio is bought by builders. The people who evaluate us are Staff engineers.
- paragraph [ref=e39]: "You are not a documentation writer who sits downstream of engineering and turns release notes into paragraphs."
- listitem [ref=e54]: Write and maintain the Clumio docs treating them as a product surface
`;

const APPLY_ONLY = `
- heading "Apply for this job" [level=2] [ref=e19]
- paragraph [ref=e23]: indicates a required field
- paragraph [ref=e95]: "Accepted file types: pdf, doc, docx, txt, rtf"
- paragraph [ref=e144]: Airbnb values diversity, inclusion & belonging for all, and is proud to be an Equal Employment Opportunity employer.
`;

test('extractPostingFromSnapshot reads heading, paragraphs, and list items', () => {
  const posting = extractPostingFromSnapshot(LISTING);
  assert.equal(posting.title, 'Technical Content Engineer, Cloud Native');
  assert.match(posting.description, /Clumio is bought by builders/i);
  assert.match(posting.description, /Write and maintain the Clumio docs/i);
});

test('a Greenhouse apply embed without a listing is not treated as a job description', () => {
  const posting = extractPostingFromSnapshot(APPLY_ONLY);
  assert.equal(posting.title, '');
  assert.equal(posting.description, '');
});

test('relatedPostingUrl maps a Greenhouse job_app embed to the job listing', () => {
  const apply = 'https://job-boards.greenhouse.io/embed/job_app?for=airbnb&token=7826337&jr_id=6adfd9ca9e3e874dbfbb0e97';
  assert.equal(
    relatedPostingUrl(apply),
    'https://job-boards.greenhouse.io/airbnb/jobs/7826337',
  );
  assert.equal(relatedPostingUrl('https://jobs.example.com/role-a'), '');
});

// ── pickGateButton ────────────────────────────────────────────────────────────

test('pickGateButton: returns null on empty snapshot', () => {
  assert.equal(pickGateButton(''), null);
});

test('pickGateButton: detects "Apply Manually" (Workday guest path)', () => {
  const tree = `
    button "Sign In" [ref=e1]
    button "Apply Manually" [ref=e2]
  `;
  assert.equal(pickGateButton(tree), 'Apply Manually');
});

test('pickGateButton: detects "Continue as Guest"', () => {
  const tree = `button "Continue as Guest" [ref=e3]`;
  assert.equal(pickGateButton(tree), 'Continue as Guest');
});

test('pickGateButton: detects "Apply for this position"', () => {
  const tree = `link "Apply for this position" [ref=e4]`;
  assert.equal(pickGateButton(tree), 'Apply for this position');
});

test('pickGateButton: detects "Apply Now"', () => {
  const tree = `button "Apply Now" [ref=e5]`;
  assert.equal(pickGateButton(tree), 'Apply Now');
});

test('pickGateButton: detects "Continue as Name" (Workday authenticated path)', () => {
  const tree = `button "Continue as Jane Smith" [ref=e6]`;
  assert.equal(pickGateButton(tree), 'Continue as Jane Smith');
});

test('pickGateButton: detects plain "Continue" button', () => {
  const tree = `button "Continue" [ref=e7]`;
  assert.equal(pickGateButton(tree), 'Continue');
});

test('pickGateButton: prefers Apply Manually over Continue when both present', () => {
  const tree = `
    button "Continue" [ref=e8]
    button "Apply Manually" [ref=e9]
  `;
  assert.equal(pickGateButton(tree), 'Apply Manually');
});

test('pickGateButton: no match on a normal application form snapshot', () => {
  const tree = `
    textbox "First Name" [ref=e1]
    textbox "Last Name" [ref=e2]
    textbox "Email" [ref=e3]
  `;
  assert.equal(pickGateButton(tree), null);
});

// ── pickApplyButton ───────────────────────────────────────────────────────────

test('pickApplyButton: returns null on empty snapshot', () => {
  assert.equal(pickApplyButton(''), null);
});

test('pickApplyButton: detects plain "Apply" button (Workday external)', () => {
  const tree = `button "Apply" [ref=e10]`;
  assert.equal(pickApplyButton(tree), 'Apply');
});

test('pickApplyButton: detects "Apply Now" button', () => {
  const tree = `button "Apply Now" [ref=e20]`;
  assert.equal(pickApplyButton(tree), 'Apply Now');
});

test('pickApplyButton: detects "Apply for this Job" button', () => {
  const tree = `button "Apply for this Job" [ref=e30]`;
  assert.equal(pickApplyButton(tree), 'Apply for this Job');
});

test('pickApplyButton: detects "Apply" link', () => {
  const tree = `link "Apply" [ref=e40]`;
  assert.equal(pickApplyButton(tree), 'Apply');
});

test('pickApplyButton: does NOT match "Apply Manually" (that is a gate button)', () => {
  const tree = `button "Apply Manually" [ref=e50]`;
  assert.equal(pickApplyButton(tree), null);
});

test('pickApplyButton: prefers exact "Apply" over broader match when both present', () => {
  const tree = `
    button "Apply" [ref=e10]
    button "Apply Now" [ref=e20]
  `;
  assert.equal(pickApplyButton(tree), 'Apply');
});

test('pickApplyButton: no match on gate page (only gate buttons)', () => {
  const tree = `
    button "Apply Manually" [ref=e1]
    button "Continue as Guest" [ref=e2]
  `;
  assert.equal(pickApplyButton(tree), null);
});
