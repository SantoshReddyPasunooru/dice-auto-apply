import * as profileService from '../services/profileService.js';

export function status(req, res) {
  res.json(profileService.setupStatus(req.profileEmail));
}

export function profile(req, res) {
  profileService.saveSetupProfile(req.profileEmail, req.body || {});
  res.json({ ok: true });
}

export function resume(req, res) {
  if (!req.file) {
    res.status(400).json({ ok: false, error: 'No file uploaded' });
    return;
  }
  const saved = profileService.saveSetupResume(req.profileEmail, req.file);
  res.json({ ok: true, filename: saved.files[0] });
}

export function gmail(req, res) {
  if (!req.file) {
    res.status(400).json({ ok: false, error: 'No file uploaded' });
    return;
  }
  res.json(profileService.saveGmailCredentials(req.profileEmail, req.file));
}

export function complete(req, res) {
  res.json({ ok: true });
}
