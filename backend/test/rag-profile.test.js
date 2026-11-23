import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-rag-profile-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const { chunkProfile, hashProfile, ensureIndex, retrieveContext, cosineSimilarity } = await import('../src/services/profileRagService.js');
const { proposeGapAnswers } = await import('../src/services/jobAnswerFill.js');
const { upsertAnswer } = await import('../src/models/applicationAnswerModel.js');

const db = initDatabase();

// Insert a test profile to get a real DB id
const profileId = db.prepare(
  "INSERT INTO profiles (email, name, phone, location, years_experience, data_json) VALUES (?, ?, ?, ?, ?, ?)"
).run('rag@test.com', 'Rag Tester', '555-0100', 'Austin, TX', 5, '{}').lastInsertRowid;

const basePerson = {
  id: profileId,
  email: 'rag@test.com',
  name: 'Rag Tester',
  phone: '555-0100',
  location: 'Austin, TX',
  current_title: 'Software Engineer',
  years_experience: 5,
  linkedin_url: 'https://linkedin.com/in/ragtester',
  github_url: 'https://github.com/ragtester',
  work_eligible: 'US Citizen',
  needs_sponsorship: false,
  default_resume: null,
  resume_path: null,
};

// ─── Fetch helpers ────────────────────────────────────────────────────────────

function stubEmbedding(text) {
  // Simple deterministic 4-dim vector based on char codes
  const vec = [0, 0, 0, 0];
  for (let i = 0; i < text.length; i++) {
    vec[i % 4] += text.charCodeAt(i) / 10000;
  }
  return vec;
}

function makeMockFetch(overrideVec = null) {
  return async (url, opts) => {
    if (!url.includes('/api/embed')) throw new Error(`Unexpected fetch: ${url}`);
    const body = JSON.parse(opts.body);
    const vec = overrideVec ?? stubEmbedding(String(body.input || ''));
    return { ok: true, json: async () => ({ embeddings: [vec] }) };
  };
}

function makeFailFetch() {
  return async () => ({ ok: false, status: 503, json: async () => ({}) });
}

// ─── 1. chunkProfile — passport ──────────────────────────────────────────────

test('chunkProfile includes passport chunk with name, email, location', () => {
  const chunks = chunkProfile(basePerson);
  const passport = chunks.find((c) => c.key === 'passport');
  assert.ok(passport, 'no passport chunk');
  assert.ok(passport.text.includes('Rag Tester'), 'name missing from passport');
  assert.ok(passport.text.includes('rag@test.com'), 'email missing from passport');
  assert.ok(passport.text.includes('Austin, TX'), 'location missing from passport');
  assert.ok(passport.text.includes('Work eligible: US Citizen'), 'work_eligible missing');
});

// ─── 2. chunkProfile — resume split by headings ───────────────────────────────

test('chunkProfile splits resume by headings', () => {
  const resumeText = 'EXPERIENCE\nSoftware Engineer at Acme 2021-2024\n\nEDUCATION\nBS Computer Science, UT Austin\n\nSKILLS\nNode.js, React, PostgreSQL';
  const resumePath = path.join(tmpRoot, 'resume-headings.txt');
  fs.writeFileSync(resumePath, resumeText);
  const person = { ...basePerson, default_resume: resumePath, id: null };
  const chunks = chunkProfile(person);
  const keys = chunks.map((c) => c.key);
  assert.ok(keys.includes('resume_experience'), 'missing resume_experience chunk');
  assert.ok(keys.includes('resume_education'), 'missing resume_education chunk');
  assert.ok(keys.includes('resume_skills'), 'missing resume_skills chunk');
  const expChunk = chunks.find((c) => c.key === 'resume_experience');
  assert.ok(expChunk.text.includes('Acme'), 'experience content not in chunk');
});

// ─── 3. chunkProfile — fixed windows when no headings ─────────────────────────

test('chunkProfile uses fixed windows when no headings', () => {
  // 900 words — should yield at least 2 chunks of 400 words each
  const words = Array.from({ length: 900 }, (_, i) => `token${i}`);
  const resumePath = path.join(tmpRoot, 'resume-noheadings.txt');
  fs.writeFileSync(resumePath, words.join(' '));
  const person = { ...basePerson, default_resume: resumePath, id: null };
  const chunks = chunkProfile(person);
  const windowChunks = chunks.filter((c) => c.key.startsWith('resume_chunk_'));
  assert.ok(windowChunks.length >= 2, `expected >=2 window chunks, got ${windowChunks.length}`);
  assert.equal(windowChunks[0].key, 'resume_chunk_0');
  assert.equal(windowChunks[1].key, 'resume_chunk_1');
});

// ─── 4. chunkProfile — Q&A chunks ─────────────────────────────────────────────

test('chunkProfile includes saved Q&A chunks', () => {
  upsertAnswer({ profileId, label: 'Work Authorization', value: 'US Citizen', source: 'human' });
  upsertAnswer({ profileId, label: 'Years of Experience', value: '5 years', source: 'human' });
  const chunks = chunkProfile(basePerson);
  const qaKeys = chunks.filter((c) => c.key.startsWith('qa_')).map((c) => c.key);
  assert.ok(qaKeys.some((k) => k.includes('Work Authorization')), 'qa chunk for Work Authorization missing');
  assert.ok(qaKeys.some((k) => k.includes('Years of Experience')), 'qa chunk for Years of Experience missing');
  const workChunk = chunks.find((c) => c.key.includes('Work Authorization'));
  assert.ok(workChunk.text.includes('US Citizen'), 'Q&A value not in chunk text');
});

// ─── 5. cosineSimilarity — identical vectors ──────────────────────────────────

test('cosineSimilarity identical vectors → 1', () => {
  const v = [1, 2, 3, 4];
  const score = cosineSimilarity(v, v);
  assert.ok(Math.abs(score - 1) < 1e-6, `expected ~1, got ${score}`);
});

// ─── 6. cosineSimilarity — orthogonal vectors ─────────────────────────────────

test('cosineSimilarity orthogonal vectors → 0', () => {
  const a = [1, 0, 0];
  const b = [0, 1, 0];
  const score = cosineSimilarity(a, b);
  assert.ok(Math.abs(score) < 1e-6, `expected ~0, got ${score}`);
});

// ─── 7. hashProfile — changes when QA count changes ──────────────────────────

test('hashProfile changes when QA count changes', () => {
  const before = hashProfile(basePerson);
  upsertAnswer({ profileId, label: 'Additional Question For Hash Test', value: 'answer', source: 'human' });
  const after = hashProfile(basePerson);
  assert.notEqual(before, after, 'hash should differ after a new Q&A row is added');
});

// ─── 8. ensureIndex — skips re-embedding when hash unchanged ─────────────────

test('ensureIndex skips re-embedding when hash unchanged', async () => {
  db.prepare('DELETE FROM profile_embeddings WHERE customer_id = ?').run(profileId);

  let embedCallCount = 0;
  const savedFetch = global.fetch;
  global.fetch = async (url, opts) => {
    if (url.includes('/api/embed')) embedCallCount++;
    return makeMockFetch()(url, opts);
  };

  try {
    await ensureIndex(basePerson);
    assert.ok(embedCallCount > 0, 'should embed on first ensureIndex call');

    embedCallCount = 0;
    await ensureIndex(basePerson); // same hash — should be a no-op
    assert.equal(embedCallCount, 0, 'should not re-embed when profile hash unchanged');
  } finally {
    global.fetch = savedFetch;
  }
});

// ─── 9. ensureIndex — clears stale rows and re-embeds on hash change ──────────

test('ensureIndex clears stale rows and re-embeds when hash changes', async () => {
  db.prepare('DELETE FROM profile_embeddings WHERE customer_id = ?').run(profileId);
  // Seed a row with a deliberately wrong hash so ensureIndex sees it as stale
  db.prepare(
    "INSERT INTO profile_embeddings (customer_id, chunk_key, chunk_text, embedding, profile_hash) VALUES (?, 'stale_key', 'old text', '[1,0,0]', 'stale_hash_000')"
  ).run(profileId);

  let embedCallCount = 0;
  const savedFetch = global.fetch;
  global.fetch = async (url, opts) => {
    if (url.includes('/api/embed')) embedCallCount++;
    return makeMockFetch()(url, opts);
  };

  try {
    await ensureIndex(basePerson);
    const staleRow = db.prepare("SELECT * FROM profile_embeddings WHERE chunk_key = 'stale_key' AND customer_id = ?").get(profileId);
    assert.equal(staleRow, undefined, 'stale row should have been deleted before re-embedding');
    assert.ok(embedCallCount > 0, 'should call embed for fresh chunks');
  } finally {
    global.fetch = savedFetch;
  }
});

// ─── 10. retrieveContext — returns null when index empty ──────────────────────

test('retrieveContext returns null when index empty', async () => {
  db.prepare('DELETE FROM profile_embeddings WHERE customer_id = ?').run(profileId);

  const savedFetch = global.fetch;
  global.fetch = makeMockFetch();
  try {
    const ctx = await retrieveContext(basePerson, 'Work Authorization');
    assert.equal(ctx, null, 'expected null when there are no index rows');
  } finally {
    global.fetch = savedFetch;
  }
});

// ─── 11. retrieveContext — returns top-k by cosine score ──────────────────────

test('retrieveContext returns top-k by cosine score', async () => {
  db.prepare('DELETE FROM profile_embeddings WHERE customer_id = ?').run(profileId);

  // Insert 3 chunks with known orthogonal embeddings
  const hash = hashProfile(basePerson);
  db.prepare(
    "INSERT INTO profile_embeddings (customer_id, chunk_key, chunk_text, embedding, profile_hash) VALUES (?, ?, ?, ?, ?)"
  ).run(profileId, 'chunk_a', 'Chunk A — work authorization details', JSON.stringify([1, 0, 0, 0]), hash);
  db.prepare(
    "INSERT INTO profile_embeddings (customer_id, chunk_key, chunk_text, embedding, profile_hash) VALUES (?, ?, ?, ?, ?)"
  ).run(profileId, 'chunk_b', 'Chunk B — education history', JSON.stringify([0, 1, 0, 0]), hash);
  db.prepare(
    "INSERT INTO profile_embeddings (customer_id, chunk_key, chunk_text, embedding, profile_hash) VALUES (?, ?, ?, ?, ?)"
  ).run(profileId, 'chunk_c', 'Chunk C — technical skills', JSON.stringify([0, 0, 1, 0]), hash);

  // Query vector is close to chunk_a: [1, 0.1, 0, 0]
  const savedFetch = global.fetch;
  global.fetch = makeMockFetch([1, 0.1, 0, 0]);
  try {
    const ctx = await retrieveContext(basePerson, 'work authorization', { k: 1 });
    assert.ok(String(ctx).includes('Chunk A'), `expected chunk_a to rank first, got: ${ctx}`);
  } finally {
    global.fetch = savedFetch;
  }
});

// ─── 12. proposeGapAnswers — fallback when ensureIndex throws ─────────────────

test('proposeGapAnswers falls back to resumeText when ensureIndex throws', async () => {
  db.prepare('DELETE FROM profile_embeddings WHERE customer_id = ?').run(profileId);

  // Make embed calls fail → ensureIndex throws → contextByLabel stays null
  const savedFetch = global.fetch;
  global.fetch = makeFailFetch();

  let chatCallCount = 0;
  const mockChat = async () => {
    chatCallCount++;
    return { message: { content: '{"Describe your experience with distributed systems": "Extensive experience."}' } };
  };

  try {
    const gapQuestions = [{ label: 'Describe your experience with distributed systems', role: 'text', options: [] }];
    const result = await proposeGapAnswers(basePerson, gapQuestions, { chat: mockChat });
    assert.ok(chatCallCount > 0, 'chat (LLM) should still be called even when embed fails');
    assert.ok(typeof result.answers === 'object', 'should return answers object');
  } finally {
    global.fetch = savedFetch;
  }
});

test('proposeGapAnswers forwards a screenshot through to the chat call as an image', async () => {
  const image = Buffer.from('fake-png-bytes').toString('base64');
  let sentContent;
  const mockChat = async ({ messages }) => {
    sentContent = messages[0].content;
    return { message: { content: '{"Preferred start date": "Immediately"}' } };
  };
  const gapQuestions = [{ label: 'Preferred start date', role: 'text', options: [] }];
  await proposeGapAnswers(basePerson, gapQuestions, { chat: mockChat, image });
  assert.ok(Array.isArray(sentContent), 'should attach the image rather than dropping it');
  assert.equal(sentContent.find((part) => part.type === 'image_url')?.image_url.url, `data:image/png;base64,${image}`);
});

test('editing an existing saved answer invalidates the retrieval cache', () => {
  upsertAnswer({ profileId, label: 'Editable answer', value: 'Old answer', source: 'human' });
  const before = hashProfile(basePerson);
  upsertAnswer({ profileId, label: 'Editable answer', value: 'Corrected answer', source: 'human' });
  assert.notEqual(hashProfile(basePerson), before);
});
