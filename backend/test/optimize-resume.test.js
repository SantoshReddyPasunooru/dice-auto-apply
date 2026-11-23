import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-optimize-resume-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
const desktopRoot = path.join(tmpRoot, 'Desktop');
const resumePath = path.join(tmpRoot, 'sunil-resume.txt');

const resumeText = [
  'SUNIL TANK',
  '+1 512-221-0911',
  'sunil@example.com',
  'https://linkedin.com/in/suniltank',
  '',
  'Healthcare AI/ML Engineer',
  'Acme Health | Jan 2020 - Present',
  '- Built data pipelines for hospital records',
  '- Deployed models on AWS',
  '- Collaborated with clinicians on model review',
  '',
  'Projects',
  '- Patient risk dashboard for care teams',
  '- Claims intake automation in Python',
].join('\n');
fs.writeFileSync(resumePath, resumeText);

const { initDatabase, getDb } = await import('../src/db/database.js');
const { saveJobLink } = await import('../src/services/jobLinkService.js');
const { readJobFields } = await import('../src/services/jobPickService.js');
const { saveProfile } = await import('../src/services/profileService.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');
const {
  atsScore,
  technicalKeywords,
  extractBullets,
  applyBulletChanges,
  frozenTokens,
  scoreForCustomer,
  optimizeResume,
  listPreparedJobs,
  getJobDescription,
  savePastedDescription,
  openPreparedResume,
} = await import('../src/services/resumeOptimizeService.js');

initDatabase();

function completePassport(overrides = {}) {
  return {
    phone: '512-221-0911',
    linkedin_url: 'https://linkedin.com/in/suniltank',
    default_resume: resumePath,
    country: 'United States',
    location: 'Austin, TX',
    work_eligible: 'Yes',
    needs_sponsorship: true,
    work_auth: 'GC-EAD',
    current_title: 'Software Engineer',
    years_experience: 6,
    expected_salary: '160000',
    how_did_you_hear: 'LinkedIn',
    available_to_start: 'Immediately',
    open_to_relocation: true,
    over_18: 'Yes',
    non_compete: 'No',
    preferred_name: 'Sunil',
    ...overrides,
  };
}

const admin = ensureAdminAccount();
const adminUser = { email: admin.email, role: 'admin' };
const job = saveJobLink(adminUser, {
  url: 'https://jobs.example.com/ads-ranking',
  title: 'Ads Ranking Engineer',
  company: 'Nextdoor',
});
const sunil = saveProfile('sunil.opt@example.com', completePassport({
  name: 'Sunil Tank',
  email: 'sunil.opt@example.com',
}));
const otherResume = path.join(tmpRoot, 'maya-resume.txt');
fs.writeFileSync(otherResume, 'MAYA CHEN\n- Secret Maya-only ranking patent\n');
saveProfile('maya.opt@example.com', completePassport({
  name: 'Maya Chen',
  email: 'maya.opt@example.com',
  default_resume: otherResume,
}));

const jd = 'Ads Ranking Engineer. Python ranking and targeting models. AWS production systems.';

test('JD store is keyed by job URL and is not a job_links column', () => {
  readJobFields(adminUser, { url: job.url }, {
    readForm: () => ({
      questions: [
        { label: 'First Name', role: 'textbox', required: true },
        { label: 'Email', role: 'textbox', required: true },
        { label: 'Resume/CV', role: 'upload', required: true },
      ],
      title: 'Ads Ranking Engineer',
      description: jd,
    }),
  });
  const stored = getJobDescription(job.url);
  assert.equal(stored.title, 'Ads Ranking Engineer');
  assert.match(stored.description, /ranking and targeting/i);
  const cols = getDb().prepare('PRAGMA table_info(job_links)').all().map((row) => row.name);
  assert.ok(!cols.includes('description'));
  assert.ok(!cols.includes('ats_score'));
  assert.ok(!cols.includes('resume_path'));
});

test('ATS score uses only that customer’s resume text', async () => {
  const weak = atsScore('Hospital data pipelines for clinicians', jd);
  const strong = atsScore('Built Python ranking and targeting models on AWS', jd);
  assert.ok(strong > weak);
  const scored = await scoreForCustomer(adminUser, { url: job.url, email: sunil.email });
  assert.equal(typeof scored.ats, 'number');
  assert.ok(scored.ats >= 0 && scored.ats <= 100);
  const other = await scoreForCustomer(adminUser, { url: job.url, email: 'maya.opt@example.com' });
  assert.notEqual(other.ats, scored.ats);
});

test('ATS ignores EEO and soft-skill fluff and scores technical keywords only', () => {
  const fluffy = [
    'We believe that diversity, equity, and belonging is essential to our mission.',
    'Strong communication and high internal motivation are required.',
    'Python, SQL, Tableau, and AWS are required.',
  ].join(' ');
  const keys = technicalKeywords(fluffy);
  assert.ok(keys.includes('python'));
  assert.ok(keys.includes('sql'));
  assert.ok(keys.includes('tableau'));
  assert.ok(keys.includes('aws'));
  assert.ok(!keys.some((row) => /diversity|believe|belonging|communication|motivation|mission/.test(row)));
  assert.equal(atsScore('Python SQL Tableau AWS engineer', fluffy), 100);
  const fluffHeavy = atsScore('Python SQL Tableau AWS engineer', fluffy);
  const allWords = atsScore('Python SQL Tableau AWS engineer', fluffy + ' members peace mind veteran disability race gender');
  assert.equal(fluffHeavy, allWords);
});

test('optimize freeze-list is unchanged in the output', async () => {
  const bullets = extractBullets(resumeText);
  assert.ok(bullets.length >= 4);
  const tokens = frozenTokens(resumeText);
  assert.ok(tokens.some((row) => /512-221-0911/.test(row)));
  assert.ok(tokens.some((row) => /linkedin.com\/in\/suniltank/.test(row)));
  assert.ok(tokens.some((row) => /Acme Health/.test(row)));
  assert.ok(tokens.some((row) => /Jan 2020/.test(row)));
  assert.ok(tokens.some((row) => /Healthcare AI\/ML Engineer/.test(row)));

  const result = await optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot,
  }, {
    chat: async () => ({
      message: {
        content: JSON.stringify({
          changes: [{
            from: '- Deployed models on AWS',
            to: '- Deployed Python ranking and targeting models on AWS',
          }],
        }),
      },
    }),
  });
  const written = fs.readFileSync(result.resume_path, 'utf8');
  for (const token of ['512-221-0911', 'sunil@example.com', 'https://linkedin.com/in/suniltank', 'Acme Health', 'Jan 2020', 'Healthcare AI/ML Engineer']) {
    assert.match(written, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.equal(written.includes('SUNIL TANK'), true);
});

test('responsibility sentences without dashes count as bullets under a role', () => {
  const text = [
    'SUNIL TANK',
    'sunil@example.com || +1 512-221-0911',
    '',
    'PROFESSIONAL EXPERIENCE:',
    '\tClient: Optum\t\tMay 2024 – Present',
    '\tRole: Senior Healthcare AI/ML Engineer',
    '\tResponsibilities:',
    'Developed full-stack healthcare applications using Java, Spring Boot, REST APIs, SQL, and modern frontend technologies, delivering maintainable and scalable features.',
    'Built responsive UI components and integrated them with backend services for clinical, claims, provider, pharmacy, and patient workflows.',
    'Designed and optimized SQL queries, data models, API integrations, and ETL workflows across PostgreSQL, Oracle, and cloud-based data platforms.',
    'Implemented automated unit, integration, and regression tests; participated in peer reviews and pair-programming to improve code quality and release confidence.',
    '',
    'EDUCATION:',
    'Bachelors in Computer Science | Jawaharlal Nehru Technological University, India.',
  ].join('\n');
  const bullets = extractBullets(text);
  assert.ok(bullets.some((row) => /Developed full-stack healthcare/i.test(row)));
  assert.equal(bullets.some((row) => /Client: Optum/i.test(row)), false);
  assert.equal(bullets.some((row) => /Role: Senior Healthcare/i.test(row)), false);
  assert.equal(bullets.some((row) => /Bachelors in Computer Science/i.test(row)), false);
  const proposed = bullets.map((row, index) => (
    index === 0 ? `${row.replace(/\.$/, '')} for ads ranking and targeting.` : row
  ));
  const next = applyBulletChanges(text, proposed);
  assert.match(next, /ads ranking and targeting/i);
  assert.match(next, /Client: Optum/);
  assert.match(next, /Senior Healthcare AI\/ML Engineer/);
  assert.match(next, /May 2024/);
  assert.match(next, /512-221-0911/);
});

test('at most 25% of bullets differ from the source', () => {
  const bullets = extractBullets(resumeText);
  const proposed = bullets.map((row, index) => (index === 0 ? `${row} plus ranking` : `${row} rewritten heavily`));
  const next = applyBulletChanges(resumeText, proposed);
  const original = new Set(bullets);
  const changed = extractBullets(next).filter((row) => !original.has(row)).length;
  assert.ok(changed <= Math.max(1, Math.round(bullets.length * 0.25)));
  assert.ok(extractBullets(next).filter((row) => original.has(row)).length >= Math.floor(bullets.length * 0.75));
});

test('a second ATS pass still stays inside the original 25% budget', async () => {
  const result = await optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot,
  }, {
    chat: async ({ messages }) => {
      const block = String(messages[0].content).split('Bullets:\n').pop() || '';
      const bullets = block.split('\n').map((row) => row.trim()).filter(Boolean);
      return {
        message: {
          content: JSON.stringify({
            changes: bullets.map((row) => ({ from: row, to: `${row} ranking targeting ads` })),
          }),
        },
      };
    },
  });
  const written = fs.readFileSync(result.resume_path, 'utf8');
  const original = new Set(extractBullets(resumeText));
  const changed = extractBullets(written).filter((row) => !original.has(row)).length;
  const cap = Math.max(1, Math.round(extractBullets(resumeText).length * 0.25));
  assert.ok(changed <= cap, `changed ${changed} cap ${cap}`);
});

test('a successful optimize writes a history row with job URL, local path, title, and timestamp', async () => {
  const before = listPreparedJobs({ day: '2099-01-01' }).rows.length;
  assert.equal(before, 0);
  const result = await optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot,
  }, {
    chat: async () => ({
      message: {
        content: JSON.stringify({
          changes: [{
            from: '- Claims intake automation in Python',
            to: '- Claims intake automation in Python for ranking-adjacent data',
          }],
        }),
      },
    }),
  });
  assert.match(result.resume_path, /project resume/);
  assert.match(result.resume_path, /Sunil Tank/);
  assert.match(result.resume_path, /Nextdoor/);
  assert.match(result.resume_path, /Ads Ranking Engineer/);
  assert.equal(fs.existsSync(result.resume_path), true);
  assert.equal(sunil.default_resume, resumePath);
  const rows = listPreparedJobs().rows;
  const latest = rows[0];
  assert.equal(latest.job_url, job.url);
  assert.equal(latest.resume_path, result.resume_path);
  assert.match(String(latest.job_title), /Ads Ranking/i);
  assert.ok(latest.created_at);
});

// Confirmed live (two separate Artefact job postings -- one wrapped via LinkedIn, one
// posted directly on the company's own careers page -- sharing the exact same
// company+title): without this, the second job's optimized resume silently overwrites the
// first's in the shared folder (and, since the submission screenshot reuses that same
// folder, the first job's proof screenshot too -- which is what actually surfaced this).
test('two different job postings sharing the same company+title get their own folders, not one shared one', async () => {
  const jobA = saveJobLink(adminUser, {
    url: 'https://jobs.example.com/ranking-dup-a', title: 'Ranking Engineer', company: 'Duplico',
  });
  const jobB = saveJobLink(adminUser, {
    url: 'https://jobs.example.com/ranking-dup-b', title: 'Ranking Engineer', company: 'Duplico',
  });
  const readForm = () => ({
    questions: [{ label: 'Email', role: 'textbox', required: true }],
    title: 'Ranking Engineer',
    description: 'Ranking Engineer. Python ranking models. AWS production systems.',
  });
  readJobFields(adminUser, { url: jobA.url }, { readForm });
  readJobFields(adminUser, { url: jobB.url }, { readForm });
  const chat = async () => ({ message: { content: JSON.stringify({ changes: [] }) } });
  const first = await optimizeResume(adminUser, { url: jobA.url, email: sunil.email, desktopRoot }, { chat });
  const second = await optimizeResume(adminUser, { url: jobB.url, email: sunil.email, desktopRoot }, { chat });
  assert.notEqual(path.dirname(first.resume_path), path.dirname(second.resume_path));
  assert.equal(fs.existsSync(first.resume_path), true);
  assert.equal(fs.existsSync(second.resume_path), true);
});

test('a failed chat writes no row and no file', async () => {
  const desktop = path.join(tmpRoot, 'fail-desktop');
  const beforeFiles = fs.existsSync(desktop) ? fs.readdirSync(desktop, { recursive: true }) : [];
  const beforeRows = listPreparedJobs().rows.length;
  await assert.rejects(() => optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot: desktop,
  }, {
    chat: async () => {
      throw new Error('OpenRouter down');
    },
  }), /could not create the new resume/i);
  assert.equal(listPreparedJobs().rows.length, beforeRows);
  const afterFiles = fs.existsSync(desktop) ? fs.readdirSync(desktop, { recursive: true }) : [];
  assert.deepEqual(afterFiles, beforeFiles);
});

test('customer A’s optimize does not read customer B’s resume', async () => {
  const prompts = [];
  await optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot,
  }, {
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return { message: { content: JSON.stringify({ changes: [] }) } };
    },
  });
  assert.ok(prompts.length >= 1);
  assert.match(prompts.join('\n'), /Built data pipelines for hospital records/);
  assert.doesNotMatch(prompts.join('\n'), /Secret Maya-only ranking patent/);
});

test('Today’s jobs lists only that day’s rows by default', async () => {
  const { insertPreparedJob } = await import('../src/models/jobResumePrepModel.js');
  insertPreparedJob({
    job_url: job.url,
    job_title: 'Old role',
    company: 'Nextdoor',
    customer_email: sunil.email,
    customer_name: 'Sunil Tank',
    resume_path: '/tmp/old.txt',
    ats_before: 10,
    ats_after: 20,
    created_at: '2020-01-02 09:00:00',
  });
  const today = listPreparedJobs();
  assert.ok(today.rows.every((row) => !String(row.created_at).startsWith('2020-01-02')));
  const old = listPreparedJobs({ day: '2020-01-02' });
  assert.ok(old.rows.length >= 1);
  assert.ok(old.rows.every((row) => String(row.created_at).startsWith('2020-01-02')));
});

test('score without a JD asks to check this job again or paste the job description', async () => {
  const other = saveJobLink(adminUser, { url: 'https://jobs.example.com/no-jd-yet' });
  const scored = await scoreForCustomer(adminUser, { url: other.url, email: sunil.email });
  assert.equal(scored.ats, null);
  assert.match(scored.warning, /check this job again or paste the job description/i);
});

test('a pasted JD is stored for that job URL and reused for ATS', async () => {
  const pasted = saveJobLink(adminUser, { url: 'https://jobs.example.com/paste-jd' });
  assert.throws(
    () => savePastedDescription(adminUser, { url: pasted.url, description: '   ' }),
    /paste the job description first/i,
  );
  const saved = savePastedDescription(adminUser, {
    url: pasted.url,
    description: 'Machine learning ranking systems for ads targeting on AWS.',
  });
  assert.match(saved.description, /ranking systems for ads targeting/i);
  const cols = getDb().prepare('PRAGMA table_info(job_links)').all().map((row) => row.name);
  assert.ok(!cols.includes('description'));
  const sunilScore = await scoreForCustomer(adminUser, { url: pasted.url, email: sunil.email });
  assert.equal(sunilScore.has_jd, true);
  assert.equal(typeof sunilScore.ats, 'number');
  const mayaScore = await scoreForCustomer(adminUser, { url: pasted.url, email: 'maya.opt@example.com' });
  assert.equal(mayaScore.has_jd, true);
  assert.equal(getJobDescription(pasted.url).description, saved.description);
});

test('stored JD is returned so This job can prefill the box', async () => {
  const scored = await scoreForCustomer(adminUser, { url: job.url, email: sunil.email });
  assert.match(String(scored.description || ''), /ranking and targeting/i);
});

test('extra sentences saved on that JD are what ATS and Optimize use', async () => {
  const extra = `${getJobDescription(job.url).description}\nMust know Kubernetes and Tableau.`;
  savePastedDescription(adminUser, { url: job.url, description: extra });
  const scored = await scoreForCustomer(adminUser, { url: job.url, email: sunil.email });
  assert.match(scored.description, /Kubernetes and Tableau/i);
  const prompts = [];
  await optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot,
  }, {
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return { message: { content: JSON.stringify({ changes: [] }) } };
    },
  });
  assert.match(prompts.join('\n'), /kubernetes|tableau/i);
});

test('optimize reports creating then saving so the admin can see progress', async () => {
  const statuses = [];
  await optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot,
  }, {
    chat: async () => ({ message: { content: JSON.stringify({ changes: [] }) } }),
    onStatus: (status) => statuses.push(status),
  });
  assert.deepEqual(statuses, ['creating', 'saving']);
});

test('open new resume opens the latest Desktop file for this customer and job', async () => {
  const first = await optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot,
  }, {
    chat: async () => ({ message: { content: JSON.stringify({ changes: [] }) } }),
  });
  const second = await optimizeResume(adminUser, {
    url: job.url,
    email: sunil.email,
    desktopRoot,
  }, {
    chat: async () => ({ message: { content: JSON.stringify({ changes: [] }) } }),
  });
  const scored = await scoreForCustomer(adminUser, { url: job.url, email: sunil.email });
  assert.equal(scored.prepared_path, second.resume_path);
  assert.notEqual(scored.prepared_path, first.resume_path);
  const opened = [];
  const shown = openPreparedResume(adminUser, { url: job.url, email: sunil.email }, {
    opener: (file) => opened.push(file),
  });
  assert.equal(shown.resume_path, second.resume_path);
  assert.deepEqual(opened, [second.resume_path]);
});

test('open new resume fails in plain English when the file is gone', () => {
  const missing = saveJobLink(adminUser, { url: 'https://jobs.example.com/open-missing' });
  assert.throws(
    () => openPreparedResume(adminUser, { url: missing.url, email: sunil.email }, { opener: () => {} }),
    /could not open the new resume/i,
  );
});

test('optimizer sends [EXTEND] when all bullets are already tech-heavy (no all-SKIP lockout)', async () => {
  // Every bullet has ≥3 tech terms — previously caused all-[SKIP] and 0 changes
  // Use only terms that appear verbatim in TECH_TERMS so the counter is deterministic
  const techHeavyResume = [
    'TECH PERSON',
    '+1 512-221-0911',
    'tech@example.com',
    '',
    'AI Engineer',
    'BigCo | Jan 2023 - Present',
    '- Built LLM serving pipelines using Python, PyTorch, and Kubernetes for production inference',
    '- Deployed Spark ETL workflows on AWS with Docker and Terraform for data pipeline automation',
    '- Implemented RAG with Redis, PostgreSQL, and Airflow for distributed knowledge retrieval',
    '- Fine-tuned BERT models with TensorFlow on GCP; served with SageMaker and Kubernetes',
  ].join('\n');
  const techHeavyPath = path.join(tmpRoot, 'tech-heavy.txt');
  fs.writeFileSync(techHeavyPath, techHeavyResume);
  saveProfile('techheavy.opt@example.com', completePassport({
    name: 'Tech Heavy',
    email: 'techheavy.opt@example.com',
    default_resume: techHeavyPath,
  }));

  const prompts = [];
  await optimizeResume(adminUser, {
    url: job.url,
    email: 'techheavy.opt@example.com',
    desktopRoot,
  }, {
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return { message: { content: JSON.stringify({ changes: [] }) } };
    },
  });

  assert.ok(prompts.length >= 1, 'LLM should be called for tech-heavy resume');
  const bulletSection = prompts[0].split('Bullets (focus').pop() || '';
  assert.doesNotMatch(bulletSection, /\[SKIP\]/, 'All-SKIP should be converted to [EXTEND]');
  assert.match(bulletSection, /\[EXTEND\]/, 'Bullets should be annotated as [EXTEND]');
});

test('optimizer calls LLM when keywords are shallow (present in <2 bullets)', async () => {
  // "kubernetes" is in skills + exactly 1 bullet — present but shallow depth
  const shallowResume = [
    'SHALLOW PERSON',
    '+1 512-221-0911',
    'shallow@example.com',
    '',
    'Technical Skills: Python, Kubernetes, Docker',
    '',
    'Professional Experience',
    'ShallowCo | Jan 2023 - Present',
    '- Deployed microservices using Python and Kubernetes on the cloud platform',
    '- Built ETL scripts with Python for data ingestion workflows at scale',
    '- Wrote unit tests and participated in code reviews for quality assurance',
  ].join('\n');
  const shallowPath = path.join(tmpRoot, 'shallow.txt');
  fs.writeFileSync(shallowPath, shallowResume);
  saveProfile('shallow.opt@example.com', completePassport({
    name: 'Shallow Test',
    email: 'shallow.opt@example.com',
    default_resume: shallowPath,
  }));

  const k8sJob = saveJobLink(adminUser, { url: 'https://jobs.example.com/k8s-shallow' });
  savePastedDescription(adminUser, {
    url: k8sJob.url,
    description: 'Requirements: Kubernetes required. Python and Docker also required.',
  });

  const prompts = [];
  await optimizeResume(adminUser, {
    url: k8sJob.url,
    email: 'shallow.opt@example.com',
    desktopRoot,
  }, {
    chat: async ({ messages }) => {
      prompts.push(messages[0].content);
      return { message: { content: JSON.stringify({ changes: [] }) } };
    },
  });

  // LLM must be called even though kubernetes IS present in the resume
  assert.ok(prompts.length >= 1, 'LLM should be called for shallow keywords');
  assert.match(prompts.join('\n'), /depth|shallow/i, 'Prompt should mention shallow/depth keywords');
});
