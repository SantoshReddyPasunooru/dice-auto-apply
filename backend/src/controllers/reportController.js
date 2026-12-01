import fs from 'node:fs';
import * as reportService from '../services/reportService.js';

export function daily(req, res, next) {
  try {
    res.json(reportService.dailyReport(req.user, { email: req.query.email, date: req.query.date }));
  } catch (error) {
    next(error);
  }
}

export async function analyzeEvidence(req, res, next) {
  try {
    res.json(await reportService.analyzeEvidenceReport(req.user, {
      email: req.body?.email,
      date: req.body?.date,
      files: req.files,
    }));
  } catch (error) {
    next(error);
  }
}

export function remove(req, res, next) {
  try {
    res.json(reportService.removeSubmittedRuns(req.user, { ids: req.body?.ids }));
  } catch (error) {
    next(error);
  }
}

export function proofScreenshot(req, res, next) {
  try {
    const filePath = reportService.proofScreenshotPath(req.user, req.params.id);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Screenshot not found' });
      return;
    }
    res.sendFile(filePath);
  } catch (error) {
    next(error);
  }
}
