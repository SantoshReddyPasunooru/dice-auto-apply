import { safeFilename } from '../lib/files.js';
import * as dataService from '../services/dataService.js';
import * as linkedinService from '../services/linkedinService.js';
import * as profileService from '../services/profileService.js';
import * as resumeTailorService from '../services/resumeTailorService.js';

function targetEmail(req) {
  return profileService.resolveTargetEmail(req.user, req.query.email || req.body?.email);
}

export function linkedinConfig(req, res) {
  res.json(linkedinService.getConfig(req.profileEmail));
}

export function resumes(req, res) {
  res.json(dataService.listResumeFiles(targetEmail(req)));
}

export function uploadResumes(req, res) {
  const files = (req.files || []).map((file) => ({
    filename: safeFilename(file.originalname),
    buffer: file.buffer,
  }));
  const setDefault = req.body?.set_default === 'true';
  res.json(dataService.saveUploadedResumes(targetEmail(req), files, setDefault));
}

export function defaultResume(req, res) {
  res.json(dataService.setDefaultResume(targetEmail(req), safeFilename(req.body?.filename || '')));
}

export function documents(req, res) {
  res.json({ documents: profileService.listDocuments(targetEmail(req)) });
}

export function uploadDocuments(req, res) {
  const files = (req.files || []).map((file) => ({
    filename: safeFilename(file.originalname),
    buffer: file.buffer,
  }));
  res.json(profileService.saveDocuments(targetEmail(req), {
    kind: req.body?.kind,
    files,
  }));
}

export function removeDocument(req, res) {
  res.json(profileService.removeDocument(targetEmail(req), req.query.filename || req.body?.filename));
}

export async function tailorEmployers(req, res) {
  res.json(await resumeTailorService.employers());
}

export async function tailorHistory(req, res) {
  res.json(await resumeTailorService.history(req.profileEmail));
}

export async function tailorPreview(req, res) {
  res.json(await resumeTailorService.preview(req.body || {}));
}

export async function tailorFinalize(req, res) {
  res.json(await resumeTailorService.finalize(req.profileEmail, req.body || {}));
}
