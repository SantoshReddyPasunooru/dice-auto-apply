import * as jobLinkService from '../services/jobLinkService.js';

export function list(req, res) {
  res.json(jobLinkService.listJobLinks());
}

export function save(req, res) {
  const saved = jobLinkService.saveJobLink(req.user, req.body || {});
  res.status(saved.already_saved ? 200 : 201).json(saved);
}

export function saveBulk(req, res) {
  res.status(201).json(jobLinkService.saveJobLinks(req.user, req.body || {}));
}

export function clear(req, res) {
  res.json(jobLinkService.clearJobLinks(req.user));
}
