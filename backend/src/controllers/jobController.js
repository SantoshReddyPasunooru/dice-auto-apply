import * as jobService from '../services/jobService.js';

function limit(req, fallback) {
  const value = Number(req.query.limit || fallback);
  return Number.isFinite(value) && value > 0 ? Math.min(value, 1000) : fallback;
}

export function dice(req, res) {
  res.json(jobService.jobsFor(req.profileEmail, 'dice', limit(req, 200)));
}

export function companies(req, res) {
  res.json(jobService.jobsFor(req.profileEmail, 'company', limit(req, 500)));
}

export function handshake(req, res) {
  res.json(jobService.jobsFor(req.profileEmail, 'handshake', limit(req, 200)));
}

export function linkedin(req, res) {
  res.json(jobService.jobsFor(req.profileEmail, 'linkedin', limit(req, 200)));
}

export function diceSession(req, res) {
  res.json(jobService.diceSessionFor(req.profileEmail));
}

export function stats(req, res) {
  res.json(jobService.statsFor(req.profileEmail));
}
