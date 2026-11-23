import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-eligibility-gates-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'gates.db');

const {
  parseRequiredYears,
  checkExperienceGate,
  parseJdCountry,
  getCandidateCountry,
  checkLocationGate,
  runHardGates,
} = await import('../src/services/jobEligibilityGates.js');

const { initDatabase } = await import('../src/db/database.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { saveProfile } = await import('../src/services/profileService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');
const { saveJobDescription } = await import('../src/models/jobDescriptionModel.js');
const { getAssessment } = await import('../src/models/jobAssessmentModel.js');
const { scoreForCustomer } = await import('../src/services/resumeOptimizeService.js');

initDatabase();

// ─── Unit: parseRequiredYears ───────────────────────────────────────────────

test('parseRequiredYears: "5+ years experience" → 5', () => {
  assert.equal(parseRequiredYears('We need 5+ years experience in machine learning.'), 5);
});

test('parseRequiredYears: "3-5 years" in context → 5 (higher of range)', () => {
  assert.equal(parseRequiredYears('Minimum 3-5 years of experience required.'), 5);
});

test('parseRequiredYears: years without experience context → null', () => {
  assert.equal(parseRequiredYears('Built services for 5 years running water systems.'), null);
});

test('parseRequiredYears: "minimum 4 years" → 4', () => {
  assert.equal(parseRequiredYears('minimum 4 years required in the field.'), 4);
});

test('parseRequiredYears: "at least 3 years" → 3', () => {
  assert.equal(parseRequiredYears('At least 3 years of professional experience.'), 3);
});

test('parseRequiredYears: "10+ years experience" → 10', () => {
  assert.equal(parseRequiredYears('We require 10+ years of industry experience.'), 10);
});

test('parseRequiredYears: no years in JD → null', () => {
  assert.equal(parseRequiredYears('We are looking for a talented engineer to join our team.'), null);
});

// ─── Unit: checkExperienceGate ──────────────────────────────────────────────

test('checkExperienceGate: 4 yrs candidate + 8 req → rejected', () => {
  const result = checkExperienceGate(
    { years_experience: 4 },
    'Requires 8+ years of experience in software engineering.',
  );
  assert.equal(result.rejected, true);
  assert.match(result.reason, /8 years/);
  assert.match(result.reason, /candidate has 4/);
});

test('checkExperienceGate: 4 yrs candidate + 6 req → not rejected (within +2)', () => {
  const result = checkExperienceGate(
    { years_experience: 4 },
    'Requires 6+ years of experience.',
  );
  assert.equal(result.rejected, false);
  assert.equal(result.reason, null);
});

test('checkExperienceGate: 4 yrs candidate + 5 req → not rejected', () => {
  const result = checkExperienceGate(
    { years_experience: 4 },
    'Minimum 5 years required.',
  );
  assert.equal(result.rejected, false);
});

test('checkExperienceGate: 0 years candidate → always passes (unknown experience)', () => {
  const result = checkExperienceGate(
    { years_experience: 0 },
    'Requires 15+ years of experience.',
  );
  assert.equal(result.rejected, false);
});

test('checkExperienceGate: no years in JD → passes', () => {
  const result = checkExperienceGate(
    { years_experience: 4 },
    'Looking for a passionate engineer to join our team.',
  );
  assert.equal(result.rejected, false);
});

// ─── Unit: parseJdCountry ───────────────────────────────────────────────────

test('parseJdCountry: "work in the US" → "United States"', () => {
  assert.equal(parseJdCountry('You must be authorized to work in the US.'), 'United States');
});

test('parseJdCountry: "fully remote" → null', () => {
  assert.equal(parseJdCountry('This role is fully remote. Must be authorized to work in the US.'), null);
});

test('parseJdCountry: "100% remote" → null', () => {
  assert.equal(parseJdCountry('100% remote position. USA location preferred.'), null);
});

test('parseJdCountry: "based in Canada" → "Canada"', () => {
  assert.equal(parseJdCountry('Role is based in Canada, onsite required.'), 'Canada');
});

test('parseJdCountry: "must be authorized to work in India" → "India"', () => {
  assert.equal(parseJdCountry('Candidates must be authorized to work in India.'), 'India');
});

test('parseJdCountry: country without location context → null', () => {
  assert.equal(parseJdCountry('We serve customers across Canada and the US every day.'), null);
});

// ─── Unit: checkLocationGate ────────────────────────────────────────────────

test('checkLocationGate: US candidate + US JD → pass', () => {
  const person = { country: 'United States', location: 'Austin, TX' };
  const jd = 'Must be authorized to work in the US.';
  const result = checkLocationGate(person, jd);
  assert.equal(result.rejected, false);
});

test('checkLocationGate: US candidate + Canada JD → rejected', () => {
  const person = { country: 'United States', location: 'Austin, TX' };
  const jd = 'Role is based in Canada, office required.';
  const result = checkLocationGate(person, jd);
  assert.equal(result.rejected, true);
  assert.match(result.reason, /Canada/);
  assert.match(result.reason, /United States/);
});

test('checkLocationGate: no country on candidate → passes (skip gate)', () => {
  const person = { location: 'Remote' };
  const jd = 'Must be authorized to work in Canada.';
  const result = checkLocationGate(person, jd);
  assert.equal(result.rejected, false);
});

test('checkLocationGate: no country in JD → passes (skip gate)', () => {
  const person = { country: 'United States', location: 'Austin, TX' };
  const jd = 'Flexible remote position, great culture.';
  const result = checkLocationGate(person, jd);
  assert.equal(result.rejected, false);
});

// ─── Unit: runHardGates ─────────────────────────────────────────────────────

test('runHardGates: experience fires first, location not checked', () => {
  const person = { years_experience: 2, country: 'United States', location: 'Austin, TX' };
  const jd = 'Must be authorized to work in Canada. Requires 10+ years of experience.';
  const result = runHardGates(person, jd);
  assert.equal(result.rejected, true);
  assert.match(result.reason, /10 years/);
});

test('runHardGates: experience passes, location checked and fires', () => {
  const person = { years_experience: 8, country: 'United States', location: 'Austin, TX' };
  const jd = 'Requires 5+ years of experience. Must be based in Canada, onsite required.';
  const result = runHardGates(person, jd);
  assert.equal(result.rejected, true);
  assert.match(result.reason, /Canada/);
});

test('runHardGates: both gates pass → not rejected', () => {
  const person = { years_experience: 6, country: 'United States', location: 'Austin, TX' };
  const jd = 'Requires 4+ years of experience. Must be authorized to work in the US.';
  const result = runHardGates(person, jd);
  assert.equal(result.rejected, false);
});

// ─── Integration: scoreForCustomer with hard gates ──────────────────────────

const resumePath = path.join(tmpRoot, 'gates-resume.txt');
fs.writeFileSync(resumePath, [
  'GATES CANDIDATE',
  '+1 512-000-0001',
  'gates@example.com',
  '',
  'Software Engineer',
  'TechCorp | Jan 2020 - Present',
  '- Built Python APIs for backend services',
  '- Deployed AWS infrastructure for production systems',
  '- Collaborated with teams on feature delivery',
].join('\n'));

const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };

const gatesPerson = saveProfile('gates.test@example.com', {
  phone: '512-000-0001',
  default_resume: resumePath,
  country: 'United States',
  location: 'Austin, TX',
  work_auth: 'GC-EAD',
  years_experience: 4,
  skills: 'Python, AWS',
});

test('integration: experience gate fires → ats: null, LLM not called', async () => {
  const expJob = saveJobLink(adminUser, {
    url: 'https://jobs.example.com/gates-exp-test',
    title: 'Senior Architect',
    company: 'BigCo',
  });
  saveJobDescription(expJob.url, {
    title: 'Senior Architect',
    description: 'Requires 10+ years of experience in software architecture. Python and AWS a plus.',
  });

  let llmCalled = false;
  const result = await scoreForCustomer(
    adminUser,
    { url: expJob.url, email: gatesPerson.email },
    { chat: async () => { llmCalled = true; return { message: { content: '{"relevance_score":80}' } }; } },
  );

  assert.equal(result.rejected, true);
  assert.equal(result.ats, null, 'ATS should be null when experience gate fires');
  assert.match(result.rejection_reason, /10 years/);
  assert.equal(llmCalled, false, 'LLM must not be called when hard gate fires');
});

test('integration: experience gate rejection stored in DB → getAssessment sees it', async () => {
  const expJob2 = saveJobLink(adminUser, {
    url: 'https://jobs.example.com/gates-exp-db',
    title: 'Principal Engineer',
    company: 'BigCo',
  });
  saveJobDescription(expJob2.url, {
    title: 'Principal Engineer',
    description: 'Must have 15+ years of industry experience.',
  });

  await scoreForCustomer(adminUser, { url: expJob2.url, email: gatesPerson.email });

  const row = getAssessment(expJob2.url, gatesPerson.email);
  assert.ok(row, 'Assessment row must exist after hard gate rejection');
  assert.equal(row.rejected, 1);
  assert.match(row.rejection_reason, /15 years/);
});

test('integration: location gate fires → ats: null, LLM not called', async () => {
  const locJob = saveJobLink(adminUser, {
    url: 'https://jobs.example.com/gates-loc-test',
    title: 'Backend Engineer',
    company: 'CanadaCo',
  });
  saveJobDescription(locJob.url, {
    title: 'Backend Engineer',
    description: 'This role is based in Canada, onsite required. Python and AWS experience welcome.',
  });

  let llmCalled = false;
  const result = await scoreForCustomer(
    adminUser,
    { url: locJob.url, email: gatesPerson.email },
    { chat: async () => { llmCalled = true; return { message: { content: '{"relevance_score":80}' } }; } },
  );

  assert.equal(result.rejected, true);
  assert.equal(result.ats, null, 'ATS should be null when location gate fires');
  assert.match(result.rejection_reason, /Canada/);
  assert.equal(llmCalled, false, 'LLM must not be called when hard gate fires');
});

test('integration: both hard gates pass → LLM called, result cached normally', async () => {
  const matchJob = saveJobLink(adminUser, {
    url: 'https://jobs.example.com/gates-match',
    title: 'Software Engineer',
    company: 'GoodCo',
  });
  saveJobDescription(matchJob.url, {
    title: 'Software Engineer',
    description: 'Requires 2+ years of experience. Must be authorized to work in the US. Python and AWS required.',
  });

  let llmCalled = false;
  const result = await scoreForCustomer(
    adminUser,
    { url: matchJob.url, email: gatesPerson.email },
    {
      chat: async () => {
        llmCalled = true;
        return {
          message: {
            content: JSON.stringify({
              relevance_score: 80,
              job_category: 'Software Engineer',
              resume_category: 'Software Engineer',
              rejection_reason: null,
              background_mismatch: false,
              mismatch_reason: null,
            }),
          },
        };
      },
    },
  );

  assert.equal(result.rejected, false);
  assert.equal(typeof result.ats, 'number', 'ATS should be computed when gates pass');
  assert.equal(llmCalled, true, 'LLM must be called when hard gates pass');

  // Verify cached — second call should not invoke LLM again
  let llmCalled2 = false;
  await scoreForCustomer(
    adminUser,
    { url: matchJob.url, email: gatesPerson.email },
    { chat: async () => { llmCalled2 = true; return { message: { content: '{}' } }; } },
  );
  assert.equal(llmCalled2, false, 'LLM must not be called on second load (cached)');
});

test('integration: background_mismatch: true from LLM → rejected even when relevance_score=80', async () => {
  const mismatchJob = saveJobLink(adminUser, {
    url: 'https://jobs.example.com/gates-background-mismatch',
    title: 'Electrical Design Engineer',
    company: 'HardwareCo',
  });
  saveJobDescription(mismatchJob.url, {
    title: 'Electrical Design Engineer',
    description: 'Requires BSEE degree. 3+ years of experience in circuit design.',
  });

  const result = await scoreForCustomer(
    adminUser,
    { url: mismatchJob.url, email: gatesPerson.email },
    {
      chat: async () => ({
        message: {
          content: JSON.stringify({
            relevance_score: 80,
            job_category: 'Electrical Engineer',
            resume_category: 'Software Engineer',
            rejection_reason: null,
            background_mismatch: true,
            mismatch_reason: 'Role requires an electrical engineering degree (BSEE); candidate has a CS/software background.',
          }),
        },
      }),
    },
  );

  assert.equal(result.rejected, true, 'Must be rejected when background_mismatch is true');
  assert.equal(result.background_mismatch, true);
  assert.match(result.rejection_reason, /electrical engineering/i);

  const row = getAssessment(mismatchJob.url, gatesPerson.email);
  assert.equal(row.rejected, 1);
  assert.equal(row.background_mismatch, 1);
  assert.match(row.mismatch_reason, /electrical engineering/i);
});

test('integration: getCandidateCountry falls back to location field', () => {
  const person = { location: 'New York, USA', years_experience: 3 };
  const country = getCandidateCountry(person);
  assert.equal(country, 'United States');
});
