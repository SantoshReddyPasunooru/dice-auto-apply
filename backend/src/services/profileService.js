import fs from 'node:fs';
import path from 'node:path';
import { diceSessionDir, profileDir, safeFilename } from '../lib/files.js';
import * as profileModel from '../models/profileModel.js';
import { isAdminEmail, listAdminEmails } from './authService.js';
import { upsertAnswers } from '../models/applicationAnswerModel.js';
import { attachPassport, syncPassportAnswers } from './applyPassport.js';
import * as dataService from './dataService.js';

export function listProfiles() {
  return dataService.syncProfiles();
}

export function listProfilesDetailed() {
  return profileModel.listProfilesDetailed().map((row) => withDocuments(attachPassport(row)));
}

export function listCustomers() {
  const admins = new Set(listAdminEmails());
  return listProfilesDetailed().filter((row) => !admins.has(String(row.email || '').trim().toLowerCase()));
}

export function resolve(requested) {
  return dataService.resolveProfile(requested);
}

function withDocuments(profile) {
  if (!profile) return profile;
  return { ...profile, documents: dataService.listDocuments(profile.email) };
}

export function getProfile(email) {
  return withDocuments(attachPassport(dataService.getProfile(email)));
}

export function saveProfile(email, body) {
  const { passport: _passport, email: requestedEmail, job_answers: jobAnswers, ...data } = body || {};
  const current = String(email || '').trim().toLowerCase();
  const next = String(requestedEmail || current).trim().toLowerCase();
  const target = next && next !== current ? changeCustomerEmail(current, next) : current;
  const saved = dataService.saveProfile(target, { ...data, email: target });
  syncPassportAnswers(saved);
  if (saved?.id && Array.isArray(jobAnswers)) {
    upsertAnswers(saved.id, jobAnswers.map((row) => ({
      label: row.label || row.question_label,
      value: row.value,
      source: 'human',
    })), 'human');
  }
  return withDocuments(attachPassport(saved));
}

export function changeCustomerEmail(from, to) {
  const current = String(from || '').trim().toLowerCase();
  const next = String(to || '').trim().toLowerCase();
  if (!next || !next.includes('@')) {
    const error = new Error('Enter a valid email');
    error.status = 400;
    throw error;
  }
  if (isAdminEmail(current) || isAdminEmail(next)) {
    const error = new Error('Admins do not apply. Use a customer email.');
    error.status = 400;
    throw error;
  }
  if (profileModel.getProfile(next)?.id) {
    const error = new Error('That email already has a profile');
    error.status = 409;
    throw error;
  }
  if (!profileModel.getProfile(current)?.id) {
    const error = new Error('That customer is not in the list');
    error.status = 404;
    throw error;
  }
  dataService.renameProfileEmail(current, next);
  return next;
}

export function listDocuments(email) {
  return dataService.listDocuments(email);
}

export function saveDocuments(email, { kind, files } = {}) {
  return dataService.saveUploadedDocuments(email, kind, files);
}

export function removeDocument(email, filename) {
  return dataService.removeDocument(email, filename);
}

export function createProfile({ name, email } = {}) {
  const normalized = String(email || '').trim().toLowerCase();
  const fullName = String(name || '').trim();
  if (!fullName || !normalized || !normalized.includes('@')) {
    const error = new Error('Enter a name and email to add a profile');
    error.status = 400;
    throw error;
  }
  if (isAdminEmail(normalized)) {
    const error = new Error('Admins do not apply. Add a customer instead.');
    error.status = 400;
    throw error;
  }
  const existing = profileModel.getProfile(normalized);
  if (existing?.id) {
    const error = new Error('That email already has a profile');
    error.status = 409;
    throw error;
  }
  return saveProfile(normalized, { name: fullName, email: normalized });
}

export function deleteCustomer(user, email) {
  if (user?.role !== 'admin') {
    const error = new Error('Only an admin can remove customers');
    error.status = 403;
    throw error;
  }
  const target = String(email || '').trim().toLowerCase();
  if (!target || !target.includes('@')) {
    const error = new Error('Pick a customer to remove');
    error.status = 400;
    throw error;
  }
  if (isAdminEmail(target)) {
    const error = new Error('Admins cannot be removed from here.');
    error.status = 400;
    throw error;
  }
  const existing = profileModel.getProfile(target);
  if (!existing?.id) {
    const error = new Error('That customer is not in the list');
    error.status = 404;
    throw error;
  }
  dataService.removeProfile(target);
  profileModel.deleteProfile(target);
  return { ok: true, email: target };
}

export function resolveTargetEmail(user, requested) {
  const self = String(user?.email || '').trim().toLowerCase();
  const target = String(requested || '').trim().toLowerCase();
  if (user?.role === 'admin') {
    if (!target) return self;
    if (isAdminEmail(target)) {
      const error = new Error('Admins do not apply. Pick a customer.');
      error.status = 400;
      throw error;
    }
    return target;
  }
  if (!target || target === self) return self;
  const error = new Error('You can only edit your own profile');
  error.status = 403;
  throw error;
}

export function connectionStatus(email) {
  const gmailToken = path.join(profileDir(email), 'gmail_token.json');
  const diceReady = path.join(diceSessionDir(email), '.dice_session_ready');
  return {
    gmail: fs.existsSync(gmailToken) ? 'connected' : 'disconnected',
    dice: fs.existsSync(diceReady) ? 'connected' : 'disconnected',
  };
}

export function setupStatus(email) {
  const profile = dataService.loadProfilesFile()[email] || {};
  const resume = dataService.loadResumesFile()[email] || {};
  const userPaths = dataService.ownerPaths(email);
  const folder = resume.resume_folder || '';
  let hasResume = false;
  if (folder && fs.existsSync(folder)) {
    hasResume = fs.readdirSync(folder).some((name) => ['.pdf', '.docx'].includes(path.extname(name).toLowerCase()));
  }
  return {
    profile: Boolean(profile.name && profile.phone),
    resume: hasResume,
    gmail: fs.existsSync(userPaths.gmailCredentials),
    email,
  };
}

export function saveSetupProfile(email, data) {
  const current = dataService.loadProfilesFile()[email] || {};
  return dataService.saveProfile(email, {
    ...current,
    name: data.name || '',
    phone: data.phone || '',
    location: data.location || '',
    work_auth: data.work_auth || '',
    years_experience: data.years_experience || 0,
    needs_sponsorship: Boolean(data.needs_sponsorship),
    open_to_relocation: Boolean(data.open_to_relocation),
    skills: data.skills || '',
    linkedin_url: data.linkedin_url || '',
    github_url: data.github_url || '',
    portfolio_url: data.portfolio_url || '',
    summary: data.summary || '',
  });
}

export function saveSetupResume(email, file) {
  const filename = safeFilename(file.originalname);
  if (!filename || !['.pdf', '.docx'].includes(path.extname(filename).toLowerCase())) {
    const error = new Error('Upload a PDF or DOCX resume');
    error.status = 400;
    throw error;
  }
  return dataService.saveUploadedResumes(email, [{ filename, buffer: file.buffer }], true);
}

export function saveGmailCredentials(email, file) {
  let parsed;
  try {
    parsed = JSON.parse(file.buffer.toString('utf8'));
  } catch {
    const error = new Error('Not a valid Gmail OAuth credentials file');
    error.status = 400;
    throw error;
  }
  if (!parsed.installed && !parsed.web) {
    const error = new Error('Not a valid Gmail OAuth credentials file');
    error.status = 400;
    throw error;
  }
  const userPaths = dataService.ownerPaths(email);
  fs.mkdirSync(userPaths.dir, { recursive: true });
  fs.writeFileSync(userPaths.gmailCredentials, file.buffer);
  return { ok: true };
}
