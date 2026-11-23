import { strictProfileReadiness } from './strictProfileReadiness.js';
import { isWorkdayJob } from './atsRouting.js';
import { answersFor, questionKey, upsertAnswers } from '../models/applicationAnswerModel.js';
import * as jobFieldModel from '../models/jobFieldModel.js';
import * as jobLinkModel from '../models/jobLinkModel.js';
import * as jobPickModel from '../models/jobPickModel.js';
import { getJobDescription, saveJobDescription } from '../models/jobDescriptionModel.js';
import * as jobAssessmentModel from '../models/jobAssessmentModel.js';
import * as jobResumePrepModel from '../models/jobResumePrepModel.js';
import { isAdminEmail } from './authService.js';
import { runHardGates } from './jobEligibilityGates.js';
import { isHumanOnlyQuestion, PASSPORT_OPTIONAL } from './applyPassport.js';
import { answerFor, bindQuestions } from './formQuestions.js';
import { readJobFormQuestions } from './jobFieldReader.js';
import { normalizeJobUrl } from './jobLinkService.js';
import { listCustomers } from './profileService.js';
import { fieldForLabel, usableResumePath } from './playbookTemplate.js';
import { optimizeResume, scoreForCustomer } from './resumeOptimizeService.js';
import fs from 'node:fs';

function requireAdmin(user) {
  if (user?.role !== 'admin') {
    const error = new Error('Only an admin can pick customers for a job');
    error.status = 403;
    throw error;
  }
}

function requireSavedJob(rawUrl) {
  const url = normalizeJobUrl(rawUrl);
  const job = url ? jobLinkModel.getJobLink(url) : null;
  if (!job) {
    const error = new Error('Pick a job first');
    error.status = 400;
    throw error;
  }
  return job;
}

// Returns the saved question list, [] for a job we've already tried to read
// and found gated behind a login/signup wall (same as Workday -- no
// job-specific questions, screen customers on baseline readiness only), or
// null if this job has never been read at all.
function storedQuestions(jobUrl) {
  const questions = jobFieldModel.getJobFields(jobUrl);
  return Array.isArray(questions) ? questions : null;
}

function jobWithPosting(job) {
  const posting = getJobDescription(job.url);
  return {
    ...job,
    title: posting?.title || job.title || '',
  };
}

function withSavedAnswers(person) {
  if (!person) return person;
  if (person._answers) return person;
  return { ...person, _answers: person.id ? answersFor(person.id) : {} };
}

function formFieldFor(question) {
  if (question.role === 'upload' || /resume|cv/i.test(question.label || '')) return 'default_resume';
  const field = fieldForLabel(question.label);
  if (field === 'first_name' || field === 'last_name') return 'name';
  return field || null;
}

function hasSavedValue(question, person) {
  if (question.role === 'upload' || /resume|cv/i.test(question.label || '')) {
    return Boolean(usableResumePath(person.default_resume || person.resume_path));
  }
  const field = formFieldFor(question);
  if (field && field !== 'default_resume') {
    const raw = person[field];
    if (typeof raw === 'boolean') return true;
    if (String(raw ?? '').trim() && !/^select/i.test(String(raw))) return true;
  }
  const bound = bindQuestions([question], person)[0];
  if (String(bound?.value || '').trim()) return true;
  if (String(answerFor(question.label, person) || '').trim()) return true;
  const answers = person._answers || {};
  const key = questionKey(question.label);
  return Boolean(String(answers[question.label] || answers[key] || '').trim());
}

function isFillableQuestion(question) {
  if (isHumanOnlyQuestion(question.label)) return false;
  const field = fieldForLabel(question.label);
  if (field && PASSPORT_OPTIONAL.includes(field)) return false;
  return true;
}

function blocksEligibility(question) {
  if (!isFillableQuestion(question)) return false;
  if (question.required === false) return false;
  return Boolean(question.required) || question.role === 'upload' || /resume|cv/i.test(question.label || '');
}

function missingKind(question) {
  const field = formFieldFor(question);
  if (field === 'default_resume') return 'resume';
  if (field) return 'profile';
  return 'answer';
}

export function missingQuestions(person, questions) {
  const ready = withSavedAnswers(person);
  return (questions || []).filter((question) => blocksEligibility(question) && !hasSavedValue(question, ready)).map((question) => ({
    label: question.label,
    role: question.role || 'textbox',
    field: formFieldFor(question),
    kind: missingKind(question),
    options: Array.isArray(question.options) ? question.options : [],
  }));
}

function isEligible(person, questions) {
  if (!questions?.length) return false;
  const ready = withSavedAnswers(person);
  return questions.every((question) => !blocksEligibility(question) || hasSavedValue(question, ready));
}

function optimizeStatusFor(eligible, gate_rejected, person, assessment, prep) {
  if (gate_rejected) return { status: 'ineligible', ats_before: null, ats_after: null, rejection_reason: null };
  if (!eligible) return { status: 'profile_incomplete', ats_before: null, ats_after: null, rejection_reason: null };
  const hasResume = Boolean(usableResumePath(person.default_resume || person.resume_path));
  if (!hasResume) return { status: 'no_resume', ats_before: null, ats_after: null, rejection_reason: null };
  const rejected = Boolean(assessment?.rejected) || Boolean(assessment?.background_mismatch);
  if (rejected) {
    return {
      status: 'rejected',
      ats_before: null,
      ats_after: null,
      rejection_reason: assessment?.mismatch_reason || assessment?.rejection_reason || null,
    };
  }
  if (prep?.resume_path) {
    return {
      status: 'optimized',
      ats_before: prep.ats_before ?? null,
      ats_after: prep.ats_after ?? null,
      rejection_reason: null,
    };
  }
  return { status: 'ready', ats_before: null, ats_after: null, rejection_reason: null };
}

function customerRow(person, pickedEmails, jdText, assessments, preps) {
  // Job-specific question gaps (missing an answer to this one job's unique
  // question) no longer block eligibility -- the live apply run fills what
  // it can and pauses for review on whatever it genuinely can't resolve.
  // Baseline profile readiness is still required before picking at all.
  const formEligible = strictProfileReadiness(person).ready;
  // Run hard gates only for form-eligible candidates (no JD → skip)
  let gate_rejected = false;
  let gate_reason = null;
  if (formEligible && jdText) {
    const gate = runHardGates(person, jdText);
    if (gate.rejected) {
      gate_rejected = true;
      gate_reason = gate.reason;
    }
  }
  // Two different jobs for this customer can never run at once -- one dedicated Chrome
  // profile means one browser process. Require it before this customer can be picked at all.
  const chromeReady = person.chrome_profile === 'Customer automation';
  const eligible = formEligible && chromeReady && !gate_rejected;
  const assessment = assessments?.get(person.email) || null;
  const prep = preps?.get(person.email) || null;
  return {
    email: person.email,
    name: person.name || person.email,
    eligible,
    gate_rejected,
    gate_reason,
    picked: eligible && pickedEmails.has(person.email),
    chrome_profile: person.chrome_profile || null,
    passport: {
      ready: eligible,
      label: eligible ? 'Eligible' : gate_rejected ? 'Ineligible' : 'Complete profile',
    },
    optimize: optimizeStatusFor(eligible, gate_rejected, person, assessment, prep),
  };
}

function snapshotFor(job) {
  if (isWorkdayJob(job.url)) {
    const picked = new Set(jobPickModel.listPickedEmails(job.url));
    return {
      job: jobWithPosting(job), questions: [], needs_check: false, started: false,
      stage: 'employer_signin',
      customers: listCustomers().map((person) => ({ ...customerRow(withSavedAnswers(person), picked, '', new Map(), new Map()), id: person.id, eligible: strictProfileReadiness(person).ready, picked: strictProfileReadiness(person).ready && picked.has(person.email) })),
      picked_count: [...picked].length,
    };
  }
  // No upfront read required -- a job's specific questions no longer gate
  // picking or eligibility (same as Workday, above). [] here just means this
  // job hasn't been read yet or came back gated; "Check this job" can still
  // fetch the real questions on demand, and the apply run re-reads live
  // anyway once it actually starts.
  const questions = storedQuestions(job.url) || [];
  const picked = new Set(jobPickModel.listPickedEmails(job.url));
  const jdText = getJobDescription(job.url)?.description || '';
  const assessments = jobAssessmentModel.listAssessments(job.url);
  const preps = jobResumePrepModel.listLatestPreps(job.url);
  const customers = listCustomers().map((person) => customerRow(withSavedAnswers(person), picked, jdText, assessments, preps));
  return {
    job: jobWithPosting(job),
    customers,
    questions,
    picked_count: customers.filter((row) => row.picked).length,
    needs_check: false,
    started: false,
  };
}

export function getJobPicks(user, url) {
  requireAdmin(user);
  return snapshotFor(requireSavedJob(url));
}

export function getJobGaps(user, { url, email } = {}) {
  requireAdmin(user);
  const job = requireSavedJob(url);
  const questions = storedQuestions(job.url);
  if (!questions) {
    const error = new Error('Could not read this job. Try again.');
    error.status = 400;
    throw error;
  }
  const wanted = String(email || '').trim().toLowerCase();
  const person = listCustomers().find((row) => row.email === wanted);
  if (!person) {
    const error = new Error('That customer is not in the list');
    error.status = 404;
    throw error;
  }

  const assessment = jobAssessmentModel.getAssessment(job.url, wanted);
  if (assessment?.rejected) {
    return {
      job: jobWithPosting(job),
      email: person.email,
      name: person.name || person.email,
      missing: [],
      eligible: false,
      rejected: true,
      rejection_reason: assessment.rejection_reason || null,
    };
  }

  const ready = withSavedAnswers(person);
  return {
    job: jobWithPosting(job),
    email: person.email,
    name: person.name || person.email,
    missing: missingQuestions(ready, questions),
    eligible: isEligible(ready, questions),
    rejected: false,
    rejection_reason: null,
  };
}

export function readJobFields(user, body = {}, { readForm = readJobFormQuestions, force = false } = {}) {
  requireAdmin(user);
  const job = requireSavedJob(body.url);
  if (isWorkdayJob(job.url)) return snapshotFor(job);
  const reuse = !force && !body.force && storedQuestions(job.url);
  if (reuse) return snapshotFor(job);
  let posting = { questions: [], title: '', description: '' };
  try {
    posting = asJobPosting(readForm(job.url));
  } catch (error) {
    if (error.status) throw error;
    const failed = new Error('Could not read this job. Try again.');
    failed.status = 400;
    throw failed;
  }
  const questions = posting.questions;
  if (!Array.isArray(questions) || !questions.length) {
    if (!posting.gated) {
      const error = new Error('Could not read this job. Try again.');
      error.status = 400;
      throw error;
    }
    // Gated behind a login/signup wall (like Workday): no job-specific
    // questions available up front. Save an empty list so future reads and
    // Pick customers treat it as already-checked, and let the apply run's
    // own signup/login handling take it from there.
    jobFieldModel.saveJobFields(job.url, []);
    if (posting.title || posting.description) {
      saveJobDescription(job.url, { title: posting.title || job.title, description: posting.description });
    }
    return snapshotFor(job);
  }
  jobFieldModel.saveJobFields(job.url, questions.map((row) => ({
    label: row.label,
    role: row.role || 'textbox',
    required: Boolean(row.required),
    options: Array.isArray(row.options) ? row.options.slice(0, 40) : [],
  })));
  if (posting.title || posting.description) {
    saveJobDescription(job.url, {
      title: posting.title || job.title,
      description: posting.description,
    });
  }
  return snapshotFor(job);
}

function asJobPosting(raw) {
  if (Array.isArray(raw)) return { questions: raw, title: '', description: '' };
  if (raw && Array.isArray(raw.questions)) {
    return {
      questions: raw.questions,
      title: String(raw.title || '').trim(),
      description: String(raw.description || '').trim(),
      gated: raw.gated || null,
    };
  }
  return { questions: [], title: '', description: '' };
}

export function saveJobPicks(user, body = {}) {
  requireAdmin(user);
  const job = requireSavedJob(body.url);
  const requested = [...new Set((body.emails || []).map((email) => String(email || '').trim().toLowerCase()).filter(Boolean))];
  const customers = listCustomers();
  const byEmail = new Map(customers.map((person) => [person.email, person]));

  for (const email of requested) {
    if (isAdminEmail(email)) {
      const error = new Error('Admins do not apply. Pick a customer.');
      error.status = 400;
      throw error;
    }
    const person = byEmail.get(email);
    if (!person) {
      const error = new Error('That customer is not in the list');
      error.status = 404;
      throw error;
    }
    // Job-specific question gaps no longer block picking -- the apply run
    // fills what it can from the profile and pauses for review on whatever
    // it genuinely can't resolve. Baseline readiness is still enforced
    // separately, at actual start time (requireCompleteProfile).
  }

  jobPickModel.replacePicks(job.url, requested);
  for (const email of requested) autoPrepareResume(job.url, email);
  return snapshotFor(job);
}

const INTERNAL_ADMIN = { role: 'admin' };

// Confirmed live: a customer picked for a job showed "Complete profile" with nothing
// actually left to complete, and the resume sat un-tailored (ATS 33%) until someone
// noticed and clicked "Optimize resume" by hand. The admin's own expectation -- and the
// UI's "A customer picked for several jobs... start automatically" copy -- is that this
// just happens. The existing background prep (sweepQueuedResumePrep) only covers jobs
// already sitting in the apply QUEUE; a job merely picked here, before anyone starts
// applying, had no equivalent trigger at all. Fire-and-forget: picking must stay fast,
// and a failure here should never block or break the pick itself -- the admin can still
// use the manual button, same as before.
function autoPrepareResume(jobUrl, email) {
  (async () => {
    try {
      const existing = jobResumePrepModel.latestPreparedJob(jobUrl, email);
      if (existing?.resume_path && fs.existsSync(existing.resume_path)) return;
      const scored = await scoreForCustomer(INTERNAL_ADMIN, { url: jobUrl, email });
      if (scored.rejected || !scored.has_resume || !scored.has_jd) return;
      await optimizeResume(INTERNAL_ADMIN, { url: jobUrl, email });
    } catch (error) {
      console.error('[job-pick] auto resume prep failed for', email, jobUrl, error.message);
    }
  })();
}

// Save manually-entered (or AI-proposed but unsaved) job answers for one customer inline.
export function saveJobAnswers(user, { url, email, answers = {} } = {}) {
  requireAdmin(user);
  const job = requireSavedJob(url);
  const wanted = String(email || '').trim().toLowerCase();
  const person = listCustomers().find((p) => p.email === wanted);
  if (!person) {
    const error = new Error('That customer is not in the list');
    error.status = 404;
    throw error;
  }
  const toSave = Object.entries(answers)
    .filter(([, v]) => String(v || '').trim())
    .map(([label, value]) => ({ label, value }));
  if (toSave.length && person.id) {
    upsertAnswers(person.id, toSave, 'human');
  }
  return snapshotFor(job);
}
