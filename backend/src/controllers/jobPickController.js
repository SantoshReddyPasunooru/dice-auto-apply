import * as jobAnswerFill from '../services/jobAnswerFill.js';
import * as jobPickService from '../services/jobPickService.js';

export function list(req, res) {
  res.json(jobPickService.getJobPicks(req.user, req.query.url));
}

export function save(req, res) {
  res.json(jobPickService.saveJobPicks(req.user, req.body || {}));
}

export function read(req, res) {
  req.setTimeout(180000);
  res.setTimeout(180000);
  res.json(jobPickService.readJobFields(req.user, req.body || {}));
}

export function gaps(req, res) {
  res.json(jobPickService.getJobGaps(req.user, { url: req.query.url, email: req.query.email }));
}

export async function fillProfiles(req, res) {
  req.setTimeout(300000); // AI fill can take a while with many customers
  res.setTimeout(300000);
  res.json(await jobAnswerFill.fillAllProfiles(req.user, { url: req.body?.url }));
}

export async function optimizeAll(req, res) {
  req.setTimeout(600000); // 10 minutes for many customers
  res.setTimeout(600000);
  res.json(await jobAnswerFill.optimizeAllProfiles(req.user, { url: req.body?.url }));
}

export function saveAnswers(req, res) {
  res.json(jobPickService.saveJobAnswers(req.user, {
    url: req.body?.url,
    email: req.body?.email,
    answers: req.body?.answers || {},
  }));
}
