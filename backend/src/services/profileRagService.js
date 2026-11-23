import crypto from 'node:crypto';
import fs from 'node:fs';
import { getDb } from '../db/database.js';
import { extractResumeText } from './resumeText.js';

// ─── Profile chunker ─────────────────────────────────────────────────────────

const HEADING_RE = /^(?:experience|work history|education|skills|projects|summary|objective|certifications|awards|publications|languages)\b/im;
const WINDOW_WORDS = 400;

/**
 * Splits a customer's profile into retrievable text chunks.
 * Returns [{ key: string, text: string }].
 *
 * Chunks:
 *   passport       — Core Profile scalar fields in one block
 *   resume_<name>  — Resume split by section headings, or fixed 400-word windows
 *   qa_<label>     — Each saved application answer
 */
export function chunkProfile(person) {
  const chunks = [];

  // Passport chunk
  const passportText = [
    `Name: ${person.name || ''}`,
    `Email: ${person.email || ''}`,
    `Phone: ${person.phone || ''}`,
    `Location: ${person.location || ''}`,
    `Title: ${person.current_title || ''}`,
    `Years exp: ${person.years_experience ?? ''}`,
    `LinkedIn: ${person.linkedin_url || ''}`,
    `GitHub: ${person.github_url || ''}`,
    `Work eligible: ${person.work_eligible || ''}`,
    `Needs sponsorship: ${person.needs_sponsorship != null ? (person.needs_sponsorship ? 'Yes' : 'No') : ''}`,
  ].join(' | ');
  chunks.push({ key: 'passport', text: passportText });

  // Resume chunks
  const resumePath = person.default_resume || person.resume_path;
  if (resumePath) {
    const resumeText = extractResumeText(resumePath);
    if (resumeText) {
      chunks.push(...splitResume(resumeText));
    }
  }

  // Saved Q&A chunks
  if (person.id) {
    const rows = getDb()
      .prepare('SELECT question_label, value FROM application_answers WHERE profile_id = ?')
      .all(Number(person.id));
    for (const row of rows) {
      const key = `qa_${String(row.question_label || '').slice(0, 80)}`;
      chunks.push({ key, text: `${row.question_label}: ${row.value}` });
    }
  }

  return chunks;
}

function splitResume(resumeText) {
  const lines = resumeText.split('\n');
  const sections = [];
  let current = null;

  for (const line of lines) {
    const headingMatch = line.trim().match(HEADING_RE);
    if (headingMatch) {
      if (current) sections.push(current);
      const headingKey = headingMatch[0].toLowerCase().replace(/\s+/g, '_');
      current = { key: `resume_${headingKey}`, lines: [line] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push(current);

  if (sections.length > 0) {
    return sections.map((s) => ({
      key: s.key,
      text: s.lines.join('\n').trim(),
    }));
  }

  // No headings found — fixed word-count windows
  const words = resumeText.split(/\s+/);
  const chunks = [];
  for (let i = 0; i < words.length; i += WINDOW_WORDS) {
    chunks.push({
      key: `resume_chunk_${Math.floor(i / WINDOW_WORDS)}`,
      text: words.slice(i, i + WINDOW_WORDS).join(' '),
    });
  }
  return chunks;
}

// ─── Profile hash ─────────────────────────────────────────────────────────────

function getResumeMtime(resumePath) {
  const file = String(resumePath || '').trim();
  if (!file) return '0';
  try {
    return String(fs.statSync(file).mtimeMs);
  } catch {
    return '0';
  }
}

/**
 * Returns a short SHA-1 fingerprint of the customer's profile state.
 * Changes when: resume file is modified, a Q&A answer is added/changed, or
 * any passport scalar field (name, email, phone, location, title, years) changes.
 */
export function hashProfile(person) {
  const resumeMtime = getResumeMtime(person.default_resume || person.resume_path);
  const qaContent = person.id
    ? JSON.stringify(getDb().prepare('SELECT question_key, value, source FROM application_answers WHERE profile_id = ? ORDER BY question_key').all(Number(person.id)))
    : '[]';
  const passport = JSON.stringify(Object.fromEntries(Object.entries(person).filter(([, value]) => value == null || ['string', 'number', 'boolean'].includes(typeof value)).sort(([a], [b]) => a.localeCompare(b))));
  return crypto
    .createHash('sha1')
    .update(`${resumeMtime}|${qaContent}|${passport}`)
    .digest('hex')
    .slice(0, 12);
}

// ─── Embedder (private) ───────────────────────────────────────────────────────

async function embedText(text) {
  const res = await fetch('http://localhost:11434/api/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'nomic-embed-text', input: text }),
  });
  if (!res.ok) throw new Error(`Ollama embed failed: ${res.status}`);
  const data = await res.json();
  return data.embeddings?.[0] ?? data.embedding;
}

// ─── Index builder ─────────────────────────────────────────────────────────────

/**
 * Builds (or confirms) a fresh embedding index for the customer.
 * If the profile hash matches the last-stored hash, returns immediately (cache hit).
 * Otherwise deletes stale rows and re-embeds all current chunks.
 * Throws if Ollama is unavailable — callers should catch and fall back.
 */
export async function ensureIndex(person) {
  if (!person?.id) throw new Error('ensureIndex requires a person with an id');

  const hash = hashProfile(person);
  const cached = getDb()
    .prepare('SELECT chunk_key FROM profile_embeddings WHERE customer_id = ? AND profile_hash = ? LIMIT 1')
    .get(Number(person.id), hash);
  if (cached) return; // index is fresh

  // Delete stale rows for this customer
  getDb().prepare('DELETE FROM profile_embeddings WHERE customer_id = ?').run(Number(person.id));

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
    upsert.run(Number(person.id), key, text, JSON.stringify(vec), hash);
  }
}

// ─── Retriever ────────────────────────────────────────────────────────────────

/**
 * Retrieves the top-k most relevant profile chunks for a gap field label.
 * Embeds the label text as the query vector and ranks by cosine similarity.
 * Returns null if the index is empty (caller should fall back to full resume).
 * Throws if Ollama is unavailable.
 */
export async function retrieveContext(person, queryLabel, { k = 5 } = {}) {
  if (!person?.id) return null;

  const rows = getDb()
    .prepare('SELECT chunk_key, chunk_text, embedding FROM profile_embeddings WHERE customer_id = ?')
    .all(Number(person.id));
  if (!rows.length) return null; // index empty — caller falls back to full resume

  const queryVec = await embedText(queryLabel);
  const scored = rows.map((row) => ({
    text: row.chunk_text,
    score: cosineSimilarity(queryVec, JSON.parse(row.embedding)),
  }));
  scored.sort((a, b) => b.score - a.score);
  const result = scored.slice(0, k).map((r) => r.text).join('\n\n---\n\n');
  console.log(`[rag] retrieved ${Math.min(k, rows.length)} chunks for "${queryLabel}"`);
  return result;
}

export function cosineSimilarity(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] ** 2;
    nb += b[i] ** 2;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-9);
}
