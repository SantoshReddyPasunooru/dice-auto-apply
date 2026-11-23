import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configFile, dataFile } from '../config/index.js';
import { readCsv, readJson, safeEmail, safeFilename, writeJson } from '../lib/files.js';
import * as jobModel from '../models/jobModel.js';
import * as profileModel from '../models/profileModel.js';
import * as recruiterModel from '../models/recruiterModel.js';

export const paths = {
  profiles: dataFile('profiles.json'),
  resumes: dataFile('resumes.json'),
  companies: configFile('applicable_companies.json'),
  companyDb: configFile('company_careers_db.json'),
};

const RESUME_KEYS = new Set(['resume_folder', 'default_resume']);
const SERVER_KEYS = new Set(['email', 'id', 'profile_uid', 'passport', 'documents', 'job_answers']);
const DOCUMENT_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

export const DOCUMENT_KINDS = {
  visa: 'Visa',
  ead: 'EAD card',
  driver_license: 'Driver license',
  passport: 'Passport',
  other: 'Other',
};

export function userPaths(uid) {
  if (!uid) throw new Error('profile uid is required for per-user storage');
  const dir = dataFile('user-data', uid);
  return {
    dir,
    applied: path.join(dir, 'applied_jobs.csv'),
    companyApplied: path.join(dir, 'external_applied_jobs.csv'),
    handshake: path.join(dir, 'handshake_applied_jobs.csv'),
    linkedinApplied: path.join(dir, 'linkedin_applied_jobs.csv'),
    recruiters: path.join(dir, 'recruiters.csv'),
    linkedinConfig: path.join(dir, 'linkedin_config.json'),
    gmailCredentials: path.join(dir, 'gmail_credentials.json'),
    tailorHistory: path.join(dir, 'resume_tailor_history.json'),
  };
}

export function ownerPaths(email) {
  const uid = profileModel.getProfileUid(email);
  if (!uid) {
    const error = new Error(`no profile for ${email}`);
    error.status = 404;
    throw error;
  }
  return userPaths(uid);
}

export function loadProfilesFile() {
  const data = readJson(paths.profiles, {});
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

export function loadResumesFile() {
  const data = readJson(paths.resumes, {});
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

export function syncProfiles() {
  const profiles = loadProfilesFile();
  const resumes = loadResumesFile();
  const emails = new Set([...Object.keys(profiles), ...Object.keys(resumes)]);
  for (const email of emails) {
    profileModel.upsertProfile(email, { email, ...(profiles[email] || {}) }, resumes[email] || {});
  }
  return profileModel.listProfiles();
}

export function resolveProfile(requested) {
  const profiles = loadProfilesFile();
  const emails = Object.keys(profiles);
  const query = String(requested || '').trim();
  if (query && profiles[query]) return query;
  if (query) {
    const match = emails.find((email) => String(profiles[email]?.name || '').toLowerCase().startsWith(query.toLowerCase()));
    if (match) return match;
  }
  if (query.includes('@')) return query;
  return emails[0] || query;
}

export function getProfile(email) {
  syncProfiles();
  return profileModel.getProfile(email) || { email };
}

export function saveProfile(email, data) {
  const profiles = loadProfilesFile();
  const resumes = loadResumesFile();
  const profileUpdates = {};
  const resumeUpdates = {};
  for (const [key, value] of Object.entries(data || {})) {
    if (SERVER_KEYS.has(key)) continue;
    if (RESUME_KEYS.has(key)) resumeUpdates[key] = value;
    else profileUpdates[key] = value;
  }
  const stored = profileModel.getProfile(email);
  const existing = Object.fromEntries(Object.entries(stored || profiles[email] || {}).filter(([key]) => !SERVER_KEYS.has(key) && !RESUME_KEYS.has(key)));
  profiles[email] = { ...existing, ...profileUpdates, ...(profiles[email]?.documents ? { documents: profiles[email].documents } : {}) };
  resumes[email] = { ...(resumes[email] || {}), ...resumeUpdates };
  const row = profileModel.upsertProfile(email, { email, ...profiles[email] }, resumes[email]);
  profiles[email].profile_uid = row.profile_uid;
  writeJson(paths.profiles, profiles);
  writeJson(paths.resumes, resumes);
  return getProfile(email);
}

export function removeProfile(email) {
  const profiles = loadProfilesFile();
  const resumes = loadResumesFile();
  delete profiles[email];
  delete resumes[email];
  writeJson(paths.profiles, profiles);
  writeJson(paths.resumes, resumes);
}

function moveDir(from, to) {
  if (!from || !to || from === to || !fs.existsSync(from)) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (!fs.existsSync(to)) {
    fs.renameSync(from, to);
    return;
  }
  for (const name of fs.readdirSync(from)) {
    fs.renameSync(path.join(from, name), path.join(to, name));
  }
}

export function documentsDir(email) {
  return dataFile('documents', safeEmail(email));
}

export function listDocuments(email) {
  const profile = loadProfilesFile()[email] || {};
  const folder = documentsDir(email);
  const rows = Array.isArray(profile.documents) ? profile.documents : [];
  return rows
    .map((row) => {
      const kind = DOCUMENT_KINDS[row.kind] ? row.kind : 'other';
      const filename = safeFilename(row.filename);
      return {
        kind,
        label: DOCUMENT_KINDS[kind],
        filename,
      };
    })
    .filter((row) => row.filename && fs.existsSync(path.join(folder, row.filename)));
}

export function saveUploadedDocuments(email, kind, files) {
  const chosen = DOCUMENT_KINDS[kind] ? kind : 'other';
  const folder = documentsDir(email);
  fs.mkdirSync(folder, { recursive: true });
  const saved = [];
  for (const file of files || []) {
    const ext = path.extname(file.filename || '').toLowerCase();
    if (!DOCUMENT_EXTS.has(ext)) continue;
    let filename = safeFilename(file.filename);
    const stem = path.basename(filename, ext);
    let n = 1;
    while (fs.existsSync(path.join(folder, filename))) {
      filename = `${stem}_${n}${ext}`;
      n += 1;
    }
    fs.writeFileSync(path.join(folder, filename), file.buffer);
    saved.push({ kind: chosen, label: DOCUMENT_KINDS[chosen], filename });
  }
  if (!saved.length) {
    const error = new Error('Select a PDF or photo (JPG, PNG, or WebP)');
    error.status = 400;
    throw error;
  }
  const profiles = loadProfilesFile();
  const current = profiles[email] || { email };
  current.documents = [...listDocuments(email), ...saved];
  profiles[email] = current;
  writeJson(paths.profiles, profiles);
  profileModel.upsertProfile(email, { email, ...current }, loadResumesFile()[email] || {});
  return { ok: true, documents: listDocuments(email) };
}

export function removeDocument(email, filename) {
  const name = safeFilename(filename);
  const filePath = path.join(documentsDir(email), name);
  if (name && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  const profiles = loadProfilesFile();
  const current = profiles[email] || { email };
  current.documents = (current.documents || []).filter((row) => row.filename !== name);
  profiles[email] = current;
  writeJson(paths.profiles, profiles);
  profileModel.upsertProfile(email, { email, ...current }, loadResumesFile()[email] || {});
  return { ok: true, documents: listDocuments(email) };
}

export function renameProfileEmail(from, to) {
  profileModel.renameProfileEmail(from, to);
  const profiles = loadProfilesFile();
  const resumes = loadResumesFile();
  profiles[to] = { ...(profiles[from] || {}), email: to };
  delete profiles[from];
  if (resumes[from] || resumes[to]) {
    const entry = { ...(resumes[from] || {}), ...(resumes[to] || {}) };
    const oldDir = entry.resume_folder;
    const newDir = dataFile('resumes', safeEmail(to));
    if (oldDir && oldDir !== newDir && fs.existsSync(oldDir)) {
      moveDir(oldDir, newDir);
      entry.resume_folder = newDir;
      if (entry.default_resume) {
        entry.default_resume = path.join(newDir, path.basename(entry.default_resume));
      }
    }
    resumes[to] = entry;
    delete resumes[from];
  }
  moveDir(documentsDir(from), documentsDir(to));
  writeJson(paths.profiles, profiles);
  writeJson(paths.resumes, resumes);
}

export function syncJobs(email, diceCsvPath) {
  const user = ownerPaths(email);
  const diceRows = readCsv(diceCsvPath).filter((row) => row.status && !row.status.includes('skipped'));
  jobModel.replaceJobs('dice', email, diceRows);

  const companyRows = readCsv(user.companyApplied).filter((row) => {
    if (!Object.values(row).some(Boolean)) return false;
    if ((row.profile_email || email) !== email) return false;
    return !String(row.status || '').includes('skipped');
  });
  jobModel.replaceJobs('company', email, companyRows);

  const handshakeRows = readCsv(user.handshake).filter((row) => !row.profile_email || row.profile_email === email);
  jobModel.replaceJobs('handshake', email, handshakeRows);

  const linkedinRows = readCsv(user.linkedinApplied).filter((row) => !row.profile_email || row.profile_email === email);
  jobModel.replaceJobs('linkedin', email, linkedinRows);
}

export function syncRecruiters(email) {
  recruiterModel.replaceRecruiters(email, readCsv(ownerPaths(email).recruiters));
}

export function listResumeFiles(email) {
  const resumes = loadResumesFile();
  const entry = resumes[email] || {};
  const folder = entry.resume_folder
    ? path.resolve(String(entry.resume_folder).replace(/^~(?=$|\/)/, os.homedir()))
    : '';
  let files = [];
  if (folder && fs.existsSync(folder) && fs.statSync(folder).isDirectory()) {
    files = fs.readdirSync(folder)
      .filter((name) => ['.pdf', '.docx'].includes(path.extname(name).toLowerCase()))
      .sort();
  }
  return {
    files,
    default: entry.default_resume ? path.basename(entry.default_resume) : '',
    resume_folder: entry.resume_folder || '',
    default_resume: entry.default_resume || '',
  };
}

export function saveUploadedResumes(email, files, setDefault) {
  const folder = dataFile('resumes', email.toLowerCase().replace(/[^a-z0-9]/g, '_'));
  fs.mkdirSync(folder, { recursive: true });
  const saved = [];
  for (const file of files) {
    const filename = file.filename;
    if (!['.pdf', '.docx'].includes(path.extname(filename).toLowerCase())) continue;
    fs.writeFileSync(path.join(folder, filename), file.buffer);
    saved.push(filename);
  }
  if (!saved.length) {
    const error = new Error('Select PDF or DOCX resumes');
    error.status = 400;
    throw error;
  }
  const resumes = loadResumesFile();
  const entry = resumes[email] || {};
  entry.resume_folder = folder;
  if (setDefault || !entry.default_resume) entry.default_resume = path.join(folder, saved[0]);
  resumes[email] = entry;
  writeJson(paths.resumes, resumes);
  profileModel.upsertProfile(email, { email, ...(loadProfilesFile()[email] || {}) }, entry);
  return { ok: true, files: saved };
}

export function setDefaultResume(email, filename) {
  const resumes = loadResumesFile();
  const entry = resumes[email] || {};
  const filePath = path.join(entry.resume_folder || '', filename);
  if (!filename || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    const error = new Error('Resume not found');
    error.status = 404;
    throw error;
  }
  entry.default_resume = filePath;
  resumes[email] = entry;
  writeJson(paths.resumes, resumes);
  return { ok: true };
}
