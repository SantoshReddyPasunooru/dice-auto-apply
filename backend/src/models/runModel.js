import { getDb } from '../db/database.js';
import * as profileModel from './profileModel.js';

export function insertRun({ feature, profileEmail, pid, command, startedAt }) {
  const profileId = profileModel.getProfileId(profileEmail);
  const result = getDb().prepare(`
    INSERT INTO runs (feature, profile_id, profile_email, pid, status, command, started_at)
    VALUES (?, ?, ?, ?, 'running', ?, ?)
  `).run(feature, profileId, profileEmail, pid, command, startedAt);
  return Number(result.lastInsertRowid);
}

export function finishRun(id, status, endedAt) {
  getDb().prepare(`
    UPDATE runs SET status = ?, ended_at = ? WHERE id = ?
  `).run(status, endedAt, id);
}

export function latestApplyRun(profileEmail, feature) {
  const profileId = profileModel.getProfileId(profileEmail);
  return getDb().prepare(`
    SELECT id, status, started_at, ended_at
    FROM runs
    WHERE profile_id = ? AND feature = ? AND command NOT LIKE '%--login%'
    ORDER BY id DESC
    LIMIT 1
  `).get(profileId, feature) || null;
}

export function recentRuns(profileEmail, limit = 20) {
  const profileId = profileModel.getProfileId(profileEmail);
  return getDb().prepare(`
    SELECT id, feature, profile_email, pid, status, command, started_at, ended_at
    FROM runs
    WHERE profile_id = ?
    ORDER BY id DESC
    LIMIT ?
  `).all(profileId, limit);
}
