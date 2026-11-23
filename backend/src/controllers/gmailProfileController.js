import * as gmailProfileService from '../services/gmailProfileService.js';

function requestedEmail(req) {
  return req.query.email || req.body?.email || '';
}

export function list(req, res) {
  res.json(gmailProfileService.list(req.user, requestedEmail(req)));
}

export function register(req, res) {
  res.status(201).json(gmailProfileService.register(req.user, requestedEmail(req)));
}

export function authorize(req, res) {
  res.status(202).json(gmailProfileService.authorize(req.user, requestedEmail(req)));
}

export function authorizationUrl(req, res) {
  res.json(gmailProfileService.authorizationUrl(req.user, requestedEmail(req)));
}

export function refresh(req, res) {
  res.json(gmailProfileService.refresh(req.user, requestedEmail(req)));
}

export function pause(req, res) {
  res.json(gmailProfileService.pause(req.user, requestedEmail(req)));
}

export function resume(req, res) {
  res.json(gmailProfileService.resume(req.user, requestedEmail(req)));
}

export function revoke(req, res) {
  res.json(gmailProfileService.revoke(req.user, requestedEmail(req)));
}

export function disable(req, res) {
  res.json(gmailProfileService.disable(req.user, requestedEmail(req)));
}

export function enable(req, res) {
  res.json(gmailProfileService.enable(req.user, requestedEmail(req)));
}
