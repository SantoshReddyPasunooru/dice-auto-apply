import * as resumeOptimizeService from '../services/resumeOptimizeService.js';
import * as jobAssessmentModel from '../models/jobAssessmentModel.js';
import { normalizeJobUrl } from '../services/jobLinkService.js';

export async function score(req, res) {
  try {
    res.json(await resumeOptimizeService.scoreForCustomer(req.user, {
      url: req.query.url,
      email: req.query.email,
    }));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
}

export async function rejectJob(req, res) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Only an admin can reject a job' });
  }
  const { url, email } = req.body || {};
  const job_url = normalizeJobUrl(url);
  if (!job_url || !email) {
    return res.status(400).json({ error: 'url and email required' });
  }
  jobAssessmentModel.setRejected(job_url, String(email).trim().toLowerCase(), 1);
  res.json({ ok: true });
}

export async function unRejectJob(req, res) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Only an admin can un-reject a job' });
  }
  const { url, email } = req.body || {};
  const job_url = normalizeJobUrl(url);
  if (!job_url || !email) {
    return res.status(400).json({ error: 'url and email required' });
  }
  jobAssessmentModel.setRejected(job_url, String(email).trim().toLowerCase(), 0);
  res.json({ ok: true });
}

export async function optimize(req, res) {
  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  const send = (payload) => res.write(`${JSON.stringify(payload)}\n`);
  try {
    const result = await resumeOptimizeService.optimizeResume(req.user, req.body || {}, {
      onStatus: (status) => send({ status }),
    });
    send({ status: 'saved', ...result });
  } catch (error) {
    send({
      status: 'error',
      error: error.message || 'Could not create the new resume. Try Optimize resume again.',
    });
  }
  res.end();
}

export function saveDescription(req, res) {
  res.json(resumeOptimizeService.savePastedDescription(req.user, req.body || {}));
}

export function openResume(req, res) {
  res.json(resumeOptimizeService.openPreparedResume(req.user, req.body || {}));
}

export function list(req, res) {
  if (req.user?.role !== 'admin') {
    const error = new Error('Only an admin can see today’s jobs');
    error.status = 403;
    throw error;
  }
  res.json(resumeOptimizeService.listPreparedJobs({ day: req.query.day }));
}
