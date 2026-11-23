import { getDb } from '../db/database.js';

export function questionKey(label) {
  return String(label || '')
    .replace(/\*+$/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
}

export function upsertAnswer({
  profileId,
  label,
  value,
  source = 'human',
  confidence = null,
} = {}) {
  const text = String(value || '').trim();
  const key = questionKey(label);
  if (!profileId || !key || !text) return null;
  getDb().prepare(`
    INSERT INTO application_answers (
      profile_id, question_key, question_label, value, source, confidence, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(profile_id, question_key) DO UPDATE SET
      question_label = excluded.question_label,
      value = excluded.value,
      source = excluded.source,
      confidence = excluded.confidence,
      updated_at = datetime('now')
  `).run(
    Number(profileId),
    key,
    String(label || '').replace(/\*+$/g, '').trim(),
    text.slice(0, 500),
    String(source || 'human'),
    Number.isFinite(Number(confidence)) ? Number(confidence) : null,
  );
  return { question_key: key, value: text };
}

export function upsertAnswers(profileId, rows = [], source = '') {
  for (const row of rows) {
    upsertAnswer({
      profileId,
      label: row.label || row.question_label,
      value: row.value,
      source: row.source || source || 'human',
      confidence: row.confidence,
    });
  }
}

export function listAnswers(profileId) {
  if (!profileId) return [];
  return getDb().prepare(`
    SELECT profile_id, question_key, question_label, value, source, confidence, updated_at
    FROM application_answers
    WHERE profile_id = ?
  `).all(Number(profileId));
}

export function answersFor(profileId) {
  const out = {};
  for (const row of listAnswers(profileId)) {
    out[row.question_key] = row.value;
    out[row.question_label] = row.value;
  }
  return out;
}
