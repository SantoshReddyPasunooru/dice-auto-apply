import * as jobAnswerFill from '../services/jobAnswerFill.js';
import * as profileService from '../services/profileService.js';

function targetEmail(req) {
  return profileService.resolveTargetEmail(req.user, req.query.email || req.body?.email);
}

export function list(req, res) {
  if (req.user?.role === 'admin') {
    res.json(profileService.listCustomers());
    return;
  }
  res.json(profileService.listProfiles());
}

export function create(req, res) {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ ok: false, error: 'Only an admin can add customers' });
    return;
  }
  res.status(201).json(profileService.createProfile(req.body || {}));
}

export function get(req, res) {
  res.json(profileService.getProfile(targetEmail(req)));
}

export function save(req, res) {
  res.json(profileService.saveProfile(targetEmail(req), req.body || {}));
}

export function remove(req, res) {
  res.json(profileService.deleteCustomer(req.user, req.query.email || req.body?.email));
}

export async function fillJobAnswers(req, res) {
  res.json(await jobAnswerFill.fillJobAnswers(req.user, req.body || {}));
}
