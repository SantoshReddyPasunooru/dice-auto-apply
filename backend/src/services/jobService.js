import fs from 'node:fs';
import path from 'node:path';
import { diceSessionDir } from '../lib/files.js';
import * as jobModel from '../models/jobModel.js';
import * as recruiterModel from '../models/recruiterModel.js';
import * as runModel from '../models/runModel.js';
import * as dataService from './dataService.js';
import * as runService from './runService.js';

function splitTimestamp(timestamp) {
  const ts = timestamp || '';
  return {
    ts,
    date: ts.slice(0, 10),
    time: ts.length > 10 ? ts.slice(11, 16) : '',
  };
}

function present(row) {
  return {
    ...splitTimestamp(row.timestamp),
    id: row.id,
    title: row.job_title,
    company: row.company,
    location: row.location,
    url: row.job_url,
    status: row.status,
    ats: row.ats,
    profile_email: row.profile_email,
    job_title: row.job_title,
    job_url: row.job_url,
    timestamp: row.timestamp,
  };
}

function diceCsv(email) {
  return path.join(diceSessionDir(email), 'applied_jobs.csv');
}

function readApplications(email) {
  const file = path.join(diceSessionDir(email), 'dice_applications.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });
}

export function diceSessionFor(email) {
  const run = runModel.latestApplyRun(email, 'dice_apply');
  if (!run) return { running: false, started_at: null, ended_at: null, applied: 0, jobs: [] };
  const from = Date.parse(run.started_at);
  const to = run.ended_at ? Date.parse(run.ended_at) : Infinity;
  const jobs = readApplications(email)
    .filter((entry) => {
      const at = Date.parse(entry.applied_at);
      return at >= from && at <= to;
    })
    .map((entry) => ({
      company: entry.company || '',
      role: entry.role || '',
      location: entry.location || '',
      work_type: entry.work_type || 'Unknown',
      applied_at: entry.applied_at,
      recruiter_email: entry.recruiter_email || '',
      email_sent: Boolean(entry.email_sent),
      job_url: entry.job_url || '',
    }))
    .reverse();
  return {
    running: !run.ended_at && runService.isRunningFor(email, 'dice_apply'),
    started_at: run.started_at,
    ended_at: run.ended_at,
    applied: jobs.length,
    jobs,
  };
}

export function jobsFor(email, source, limit) {
  dataService.syncJobs(email, diceCsv(email));
  return jobModel.listJobs(source, email, limit).map(present);
}

export function statsFor(email) {
  dataService.syncJobs(email, diceCsv(email));
  dataService.syncRecruiters(email);
  const dice = jobModel.countJobs('dice', email);
  const company = jobModel.countJobs('company', email);
  const recruiters = recruiterModel.listRecruiters(email);
  return {
    dice_applied: dice.applied,
    dice_errors: dice.errors,
    company_applied: company.applied,
    company_errors: company.errors,
    recruiters_total: recruiters.length,
    recruiters_replied: recruiters.filter((row) => ['replied', 'interview'].includes(row.last_status)).length,
    interviews: recruiters.filter((row) => row.last_status === 'interview').length,
  };
}
