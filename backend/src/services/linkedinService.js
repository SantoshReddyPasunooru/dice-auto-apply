import fs from 'node:fs';
import { readJson, writeJson } from '../lib/files.js';
import * as dataService from './dataService.js';

export function getConfig(email) {
  const cfg = readJson(dataService.ownerPaths(email).linkedinConfig, {});
  return {
    keywords: (cfg.search_keywords || ['gen ai']).join(' '),
    job_types: cfg.job_types || ['OPT', 'W2'],
    target_roles: (cfg.target_roles || []).join(', '),
    experience_levels: cfg.experience_levels || ['junior'],
    locations: cfg.locations || [],
    date: cfg.date_filter || 'past-week',
  };
}

export function saveRunConfig(email, body) {
  const userPaths = dataService.ownerPaths(email);
  const config = readJson(userPaths.linkedinConfig, {});
  config.search_keywords ??= [];
  config.job_types ??= ['OPT', 'W2', 'C2C'];
  config.target_roles ??= ['Software Engineer', 'Gen AI Engineer'];
  config.experience_levels ??= ['any'];
  config.date_filter ??= 'past-week';
  config.max_posts ??= 60;
  config.max_emails ??= 25;
  config.delay_min ??= 6;
  config.delay_max ??= 14;
  config.resume_match_threshold ??= 0.4;
  if (body.keywords) config.search_keywords = String(body.keywords).split(/\s+/).filter(Boolean);
  for (const key of ['job_types', 'target_roles', 'experience_levels', 'locations']) {
    if (body[key]) config[key] = body[key];
  }
  if (body.date != null) config.date_filter = body.date;
  config.sender_email = email;
  config.updated_at = new Date().toISOString().slice(0, 19);
  fs.mkdirSync(userPaths.dir, { recursive: true });
  writeJson(userPaths.linkedinConfig, config);
}

export function saveExperience(email, body) {
  if (!body.experience_levels) return;
  const profiles = dataService.loadProfilesFile();
  const profile = profiles[email] || {};
  profile.experience_levels = body.experience_levels;
  if (body.max_required_years != null && body.max_required_years !== '') {
    profile.max_required_years = Math.max(0, Number(body.max_required_years));
  }
  profiles[email] = profile;
  writeJson(dataService.paths.profiles, profiles);
}
