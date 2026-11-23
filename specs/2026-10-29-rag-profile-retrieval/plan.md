# Plan — RAG profile retrieval for LLM gap fill (Phase 1, subphase 5c)

## Files to create

| File | Purpose |
|------|---------|
| `backend/src/services/profileRagService.js` | Chunker, embedder, retriever, cache invalidation |

## Files to modify

| File | Change |
|------|--------|
| `backend/src/db/schema.sql` | Add `profile_embeddings` table |
| `backend/src/db/database.js` | Create `profile_embeddings` table in `initDatabase` / `migrateSchema` |
| `backend/src/services/jobAnswerFill.js` | Call `retrieveContext` before LLM; update prompt with retrieved chunks + grounding instruction |
| `specs/roadmap.md` | Add subphase 5c entry between 5b and 6 |

## Tests to create

| File | Key cases |
|------|-----------|
| `backend/test/rag-profile.test.js` | Chunker unit tests; cosine similarity unit; hash invalidation; retriever returns top-k; graceful fallback when embedding unavailable |

---

## 1. Schema (`schema.sql`)

Add before the final line:

```sql
CREATE TABLE IF NOT EXISTS profile_embeddings (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id  INTEGER NOT NULL,
  chunk_key    TEXT    NOT NULL,
  chunk_text   TEXT    NOT NULL,
  embedding    TEXT    NOT NULL,          -- JSON float array (nomic-embed-text: 768 dims)
  profile_hash TEXT    NOT NULL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  UNIQUE (customer_id, chunk_key)
);
```

`database.js` migration: add `CREATE TABLE IF NOT EXISTS profile_embeddings …` to `migrateSchema`
(no `ensureColumn` needed; the whole table is new).

---

## 2. `profileRagService.js` (new)

### 2a. Profile chunker — `chunkProfile(person)`

Returns `[{ key, text }]`:

```
passport   → one chunk: "Name: … | Email: … | Phone: … | Location: … | Title: … | Years exp: … | LinkedIn: … | GitHub: … | Work eligible: … | Needs sponsorship: …"

resume_*   → split resumeText by section headings:
               regex: /^(?:experience|work history|education|skills|projects|summary|
                           objective|certifications|awards|publications|languages)\b/im
             each heading + its following lines = one chunk (key = "resume_<heading>")
             if no headings found: fixed 400-word windows ("resume_chunk_0", "resume_chunk_1", …)

qa_<label> → for each row in application_answers for this customer:
               key = "qa_" + label (truncated to 80 chars)
               text = "<label>: <value>"
```

### 2b. Profile hash — `hashProfile(person)`

```js
import crypto from 'node:crypto';

export function hashProfile(person) {
  const resumeMtime = getResumeMtime(person.default_resume || person.resume_path);
  const qaCount     = getDb().prepare('SELECT COUNT(*) AS n FROM application_answers WHERE customer_id = ?').get(person.id)?.n ?? 0;
  const passport    = `${person.name}|${person.email}|${person.phone}|${person.location}|${person.current_title}|${person.years_experience}`;
  return crypto.createHash('sha1').update(`${resumeMtime}|${qaCount}|${passport}`).digest('hex').slice(0, 12);
}
```

### 2c. Embedder — `embedText(text)` (private)

```js
async function embedText(text) {
  const res = await fetch('http://localhost:11434/api/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'nomic-embed-text', input: text }),
  });
  if (!res.ok) throw new Error(`Ollama embed failed: ${res.status}`);
  const data = await res.json();
  return data.embeddings?.[0] ?? data.embedding;  // handle both API shapes
}
```

### 2d. Index builder — `ensureIndex(person)` (exported)

```js
export async function ensureIndex(person) {
  const hash   = hashProfile(person);
  const cached = getDb().prepare(
    'SELECT chunk_key FROM profile_embeddings WHERE customer_id = ? AND profile_hash = ? LIMIT 1'
  ).get(person.id, hash);
  if (cached) return; // index is fresh

  // Clear stale rows for this customer
  getDb().prepare('DELETE FROM profile_embeddings WHERE customer_id = ?').run(person.id);

  const chunks = chunkProfile(person);
  const upsert = getDb().prepare(`
    INSERT INTO profile_embeddings (customer_id, chunk_key, chunk_text, embedding, profile_hash)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(customer_id, chunk_key) DO UPDATE SET
      chunk_text   = excluded.chunk_text,
      embedding    = excluded.embedding,
      profile_hash = excluded.profile_hash
  `);

  for (const { key, text } of chunks) {
    const vec = await embedText(text);
    upsert.run(person.id, key, text, JSON.stringify(vec), hash);
  }
}
```

### 2e. Retriever — `retrieveContext(person, queryLabel, { k = 5 } = {})` (exported)

```js
export async function retrieveContext(person, queryLabel, { k = 5 } = {}) {
  const rows = getDb().prepare(
    'SELECT chunk_key, chunk_text, embedding FROM profile_embeddings WHERE customer_id = ?'
  ).all(person.id);
  if (!rows.length) return null; // index empty — caller falls back to full resume

  const queryVec = await embedText(queryLabel);
  const scored   = rows.map((row) => ({
    text:  row.chunk_text,
    score: cosineSimilarity(queryVec, JSON.parse(row.embedding)),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k).map((r) => r.text).join('\n\n---\n\n');
}

function cosineSimilarity(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-9);
}
```

---

## 3. `jobAnswerFill.js` — update `proposeGapAnswers`

Current:
```js
const resumeText = extractResumeText(person.default_resume || person.resume_path);
// … passes resumeText to proposeJobAnswers
```

New:

```js
import { ensureIndex, retrieveContext } from './profileRagService.js';

export async function proposeGapAnswers(person, gapQuestions, { chat } = {}) {
  if (!gapQuestions?.length) return { answers: {}, warning: '' };

  // Build RAG context per gap field (best-effort; fall back to full resume on error).
  let contextByLabel = null;
  try {
    await ensureIndex(person);
    contextByLabel = {};
    for (const q of gapQuestions) {
      contextByLabel[q.label] = await retrieveContext(person, q.label);
    }
  } catch {
    contextByLabel = null; // will fall back to raw resumeText in proposeJobAnswers
  }

  const resumeText = extractResumeText(person.default_resume || person.resume_path);
  const savedAnswers = person.id ? answersFor(person.id) : {};

  const proposed = await proposeJobAnswers({
    questions:      gapQuestions,
    profile:        person,
    resumeText,
    savedAnswers,
    ragContext:     contextByLabel, // new param — null means use resumeText as before
    chat:           chat || defaultFillChat,
  });

  // … save answers, return as before
}
```

`proposeJobAnswers` in `jobAnswerFill.js` (or its prompt builder) uses `ragContext[label]` when
available as the context block, replacing the raw resume dump. Adds the grounding instruction:

```
IMPORTANT: Answer ONLY from the profile context provided for each question below.
Do not use any knowledge from the internet or from your training data.
If the answer cannot be found in the context, respond with "Not specified".
```

---

## 4. Tests (`backend/test/rag-profile.test.js`)

| Test | Description |
|------|-------------|
| `chunkProfile splits resume by headings` | Resume with Experience/Education/Skills sections → 3+ chunks with correct keys |
| `chunkProfile uses fixed windows when no headings` | Plain-text resume → chunks named `resume_chunk_0`, `resume_chunk_1`, … |
| `chunkProfile includes passport chunk` | Returns a chunk with key `passport` containing name, email, location |
| `chunkProfile includes saved Q&A chunks` | Each saved answer row → `qa_<label>` chunk |
| `cosineSimilarity identical vectors → 1` | Unit test |
| `cosineSimilarity orthogonal vectors → 0` | Unit test |
| `hashProfile changes when QA count changes` | Insert a new answer row → hash differs |
| `ensureIndex skips re-embedding when hash unchanged` | Call ensureIndex twice; mock embedText; second call makes 0 embedText calls |
| `ensureIndex clears stale rows and re-embeds when hash changes` | Change profile → stale rows deleted, new rows inserted |
| `retrieveContext returns top-k by cosine score` | 3 chunks, query closest to chunk 2 → chunk 2 is first in result |
| `retrieveContext returns null when index empty` | No rows → returns null (fallback path) |
| `proposeGapAnswers falls back to resumeText when ensureIndex throws` | Mock ensureIndex to throw → proposeJobAnswers still called with resumeText |

---

## Verification

1. `node --test` — all existing + new tests green
2. Trigger a gap-field run on a Greenhouse form; check server logs show `[rag] retrieved N chunks for "<label>"`
3. Verify the filled answer matches the resume content (not a hallucinated value)
4. Kill Ollama; verify run still completes (fallback to full resumeText, no crash)
5. Run same customer twice without profile change; verify no new embed calls (cache hit)
