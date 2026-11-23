import * as authService from '../services/authService.js';
import * as profileModel from '../models/profileModel.js';

export function attachAuth(req, res, next) {
  const header = String(req.get('authorization') || '');
  const queryToken = String(req.query.auth || '').trim();
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : queryToken;
  req.authToken = token;
  req.user = authService.touchSession(token);
  req.profileEmail = req.user?.email || '';
  req.profileId = req.user?.profile_id || profileModel.getProfileId(req.profileEmail);
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    res.status(401).json({ ok: false, error: 'unauthorized' });
    return;
  }
  next();
}

export function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }
  const status = error.status || 500;
  res.status(status).json({ ok: false, error: error.message || 'Server error' });
}
