import * as recruiterService from '../services/recruiterService.js';

export function list(req, res) {
  const limit = Math.min(Number(req.query.limit || 500), 1000);
  res.json(recruiterService.listRecruiters(req.profileEmail, req.query.src || '', Number.isFinite(limit) ? limit : 500));
}
