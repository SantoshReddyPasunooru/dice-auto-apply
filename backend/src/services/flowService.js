import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index.js';
import { readJson, writeJson } from '../lib/files.js';
import * as jobModel from '../models/jobModel.js';
import * as profileModel from '../models/profileModel.js';
import * as workflowModel from '../models/workflowModel.js';
import { isConfirmation, pageFromCli } from './applyJudge.js';
import { extractQuestions, optionsByLabel, playbookFromQuestions, remainingRequired, valuesByLabel } from './formQuestions.js';
import { chatDeepSeek, chatOllama } from './ollamaChat.js';
import {
  closeLiveSession,
  connectHeadedBrowser,
  forgetLiveSession,
  getLiveSession,
  liveWatchState,
  rememberLiveSession,
  replayBoundForm,
  usableFormPage,
  watchablePage,
} from './formReplay.js';
import * as applicationAnswerModel from '../models/applicationAnswerModel.js';
import {
  attachPassport,
  llmShouldSkip,
  passportCompleteness,
} from './applyPassport.js';
import { composePlaybookAnswers, formatAnswerValue, proposeFromSources, proposePlaybookAnswers } from './answerRag.js';
import { emptyPlaybookFields, fillFromPlaybook, parsePlaybookAnswers, runCli } from './playbookFill.js';
import { extractResumeText } from './resumeText.js';
import * as profileService from './profileService.js';
import {
  bindPlaybook,
  draftPlaybook,
  fieldForLabel,
  looksLikeLocation,
  profileFields,
  questionsFromForm,
  renderTemplate,
  templatizeQuestions,
  usableResumePath,
} from './playbookTemplate.js';
import {
  armRecordUploads,
  chooseResumeFile,
  closeHeadedSession,
  fulfillRecordChooser,
  openHeaded,
  pendingFileChooser,
  pickRecordFile,
  snapshotFormPage,
} from './playwrightCli.js';
import { nextAction, summarizeThread } from './workflowService.js';

const JOB_SOURCES = ['company', 'dice', 'handshake', 'linkedin'];
const SKILLS_PATH = () => path.join(config.projectRoot, '.github', 'playwright_CLISkills.md');
const replayJobs = new Map();

function startReplayJob(id, fn) {
  if (replayJobs.has(id)) return replayJobs.get(id);
  const done = Promise.resolve()
    .then(fn)
    .finally(() => replayJobs.delete(id));
  replayJobs.set(id, done);
  return done;
}

function replayJobActive(thread) {
  if (!thread?.thread_id) return false;
  const prefix = `${thread.thread_id}`;
  for (const key of replayJobs.keys()) {
    if (key === prefix || String(key).startsWith(`${prefix}:`)) return true;
  }
  return false;
}

export function isAdmin(role) {
  return String(role || '').toLowerCase() === 'admin';
}

export function companyFromInput(company, url) {
  const named = String(company || '').trim();
  if (named) return named;
  try {
    const parsed = new URL(url);
    const fromQuery = parsed.searchParams.get('for') || parsed.searchParams.get('company');
    if (fromQuery) return titleCase(fromQuery);
    const host = parsed.hostname.replace(/^www\./, '');
    const first = host.split('.')[0];
    if (first && !['job-boards', 'boards', 'jobs', 'careers', 'www'].includes(first)) {
      return titleCase(first);
    }
    const part = parsed.pathname.split('/').filter(Boolean)[0];
    return part ? titleCase(part) : 'Company';
  } catch {
    return 'Company';
  }
}

export const STEP_ORDER = ['job', 'record', 'playbook', 'replay', 'resume', 'hitl', 'done'];

export const FILL_STAGES = [
  { id: 'open', step: '1', label: 'Open job' },
  { id: 'playbook', step: '2', label: 'Build playbook' },
  { id: 'profile', step: '3', label: 'Fill from resume / profile' },
  { id: 'llm', step: '4', label: 'Fill remaining with LLM' },
  { id: 'live', step: '5', label: 'Fill live form' },
  { id: 'finish', step: '6', label: 'Waiting for you to review and submit' },
];

export const FILL_HEARTBEAT_ALIVE_MS = 3000;
export const FILL_STALE_RUNNING_MS = 15000;
export const FILL_LLM_TIMEOUT_MS = 8000;
export const FILLING_STAGE_IDS = ['open', 'playbook', 'profile', 'llm', 'live'];
const FILL_WATCHING_DETAIL = 'Waiting for you to review and submit · watching the headed page';

export function fillProgress(meta = {}, latest = {}, now = Date.now()) {
  const thread = latest || {};
  let stage = String(meta.fill_stage || '').trim();
  if (!stage && thread.status === 'recording') stage = 'open';
  if (!stage && thread.status === 'running') stage = 'open';
  if (!stage && (thread.current_step === 'hitl' || thread.status === 'paused' || thread.status === 'applied')) {
    stage = 'finish';
  }
  let detail = String(meta.fill_detail || '').trim();
  if (stage === 'finish' && !detail) detail = FILL_WATCHING_DETAIL;
  const heartbeatAt = String(meta.fill_heartbeat_at || '').trim();
  const beat = Date.parse(heartbeatAt);
  const ageMs = Number.isFinite(beat) ? Math.max(0, now - beat) : 0;
  const filling = FILLING_STAGE_IDS.includes(stage);
  const alive = stage === 'finish' || (filling && (!heartbeatAt || ageMs < FILL_HEARTBEAT_ALIVE_MS));
  const index = FILL_STAGES.findIndex((row) => row.id === stage);
  return {
    stage,
    detail,
    heartbeat_at: heartbeatAt,
    age_ms: ageMs,
    alive,
    stages: FILL_STAGES.map((row, order) => ({
      ...row,
      state: index < 0 ? 'idle' : (order < index ? 'done' : order === index ? 'current' : 'idle'),
    })),
  };
}

export function inferStep(thread) {
  if (!thread) return 'job';
  if (thread.status === 'running') return 'replay';
  if (thread.current_step) return thread.current_step;
  if (thread.status === 'recording') return 'record';
  if (thread.status === 'paused') return 'hitl';
  if (thread.status === 'failed') return 'replay';
  if (thread.mode === 'replay') return thread.status === 'applied' ? 'done' : 'replay';
  if (thread.playbook_text) return 'playbook';
  return 'job';
}

export function nodeStates(thread) {
  const states = Object.fromEntries(STEP_ORDER.map((id) => [id, 'idle']));
  if (!thread) {
    states.job = 'current';
    return states;
  }
  const step = inferStep(thread);
  const index = Math.max(0, STEP_ORDER.indexOf(step));
  STEP_ORDER.forEach((id, order) => {
    if (order < index) states[id] = 'done';
    else if (order === index) states[id] = thread.status === 'failed' ? 'blocked' : 'current';
  });
  return states;
}

export function snapshot({
  role, profileId, profileEmail, company, applicantId, watchPage, fillPage, applyForm, probePage, chat, llmTimeoutMs,
}) {
  const admin = isAdmin(role);
  const viewingId = admin
    ? (applicantId ? Number(applicantId) : null)
    : profileId;
  let latest = company
    ? workflowModel.latestThread(company, viewingId)
    : workflowModel.listRecentThreads(viewingId, 1)[0] || null;
  let fill_pending = Promise.resolve();
  const watching = latest?.status === 'recording'
    || latest?.current_step === 'hitl'
    || latest?.status === 'paused';
  if (latest && watching) {
    const resume = readJobMeta(latest).teacher_resume || '';
    const watched = (watchPage || (() => defaultHitlWatch(latest, resume)))();
    if (latest.status === 'recording') {
      rememberFormSnapshot(latest, watched);
      fill_pending = Promise.resolve(queueTeacherPrefill(latest, watched, fillPage, { chat, applyForm, llmTimeoutMs }))
        .catch(() => {});
      latest = maybeFinishRecording(latest, () => watched) || latest;
    }
    if (latest?.current_step === 'hitl') {
      if (!watchPage) refreshHitlWatch(latest);
      if (isWatchedConfirmation(watched)) {
        finishHitlAsApplied(latest, watched);
      } else {
        captureHitlFromWatch(latest, watched);
      }
      latest = workflowModel.getThread(latest.thread_id) || latest;
    }
  }
  if (latest?.status === 'running' && !replayJobActive(latest) && !watchPage) {
    failRunningReplay(latest, new Error('Replay stopped before the headed form opened. Click Replay again.'));
    latest = workflowModel.getThread(latest.thread_id) || latest;
  }
  if (latest && !latest.current_step) {
    latest = workflowModel.updateThreadStep(latest.thread_id, inferStep(latest));
  }
  const companyName = company || latest?.company_name || '';
  const meta = latest ? pulseHumanWait(latest, readJobMeta(latest)) : {};
  const profiles = selectableProfiles(admin, profileId, profileEmail);
  const passportProfile = (latest && profileFromThread(latest))
    || profiles.find((row) => row.id === viewingId)
    || profiles[0]
    || {};
  return {
    role: admin ? 'admin' : 'user',
    can_select_profiles: admin,
    profiles,
    jobs: candidateJobs(profileEmail, admin),
    company: companyName,
    latest,
    threads: companyName ? workflowModel.listThreads(companyName, viewingId) : [],
    families: companyName ? workflowModel.listFamilies(companyName) : [],
    replay_results: meta.replay_results || [],
    fill_progress: fillProgress(meta, latest || {}),
    fill_pending,
    hitl: pendingHitl(latest, meta),
    resume: pendingResume(latest, meta),
    passport: passportCompleteness(passportProfile),
    summary: summarizeThread(latest),
    next_action: nextAction(latest),
    nodes: nodeStates(latest),
  };
}

export function startApply({
  role,
  profileId,
  profileEmail,
  body,
  openPage = openHeaded,
  recordPage = defaultRecordPage,
}) {
  const job = resolveJob(body, profileEmail, isAdmin(role));
  if (!job.job_url) {
    const error = new Error('Job link is required');
    error.status = 400;
    throw error;
  }
  const applicants = resolveApplicants(body, role, profileId, profileEmail);
  if (!applicants.length) {
    const error = new Error('Select at least one profile');
    error.status = 400;
    throw error;
  }
  const teacher = applicants[0];
  const others = applicants.slice(1);
  const store = jobStore(job.company, job.job_url);
  writeJson(store.metaPath, {
    job_url: job.job_url,
    job_title: job.job_title,
    company: job.company,
    teacher_profile_id: teacher.id,
    teacher_resume: teacher.default_resume || teacher.resume_path || '',
    replay_profile_ids: others.map((row) => row.id),
    replay_results: [],
    fill_stage: 'open',
    fill_detail: '',
    fill_heartbeat_at: new Date().toISOString(),
    teacher_prefilled: false,
    teacher_fill_running: false,
    teacher_fill_done: false,
  });
  const thread = createTeacherThread(job, teacher, store.playbookPath);
    const headed = openPage(thread.job_url, { session: thread.thread_id });
  recordPage({
    session: thread.thread_id,
    url: thread.job_url,
    resume: teacher.default_resume || teacher.resume_path || '',
  });
  const latest = workflowModel.getThread(thread.thread_id);
  const passport = passportCompleteness(teacher);
  if (!passport.ready) {
    writeJson(store.metaPath, {
      ...readJson(store.metaPath, {}),
      fill_stage: 'open',
      fill_detail: `${passport.label} — finish Profile`,
      fill_heartbeat_at: new Date().toISOString(),
    });
  }
  return {
    threads: [latest],
    latest,
    fill_progress: fillProgress(readJobMeta(latest), latest),
    headed,
    questions: [],
    company: latest.company_name,
    passport,
    summary: summarizeThread(latest),
    next_action: nextAction(latest),
    nodes: nodeStates(latest),
  };
}

export async function openApply({
  role, profileId, profileEmail, body, openPage = openHeaded, connectHeaded = connectHeadedBrowser,
  applyForm = replayBoundForm, chat = chatOllama, runCli: run = runCli, skillsText,
}) {
  const thread = resolveOpenThread(body, role, profileId);
  const url = thread?.job_url || String(body.job_url || '').trim();
  if (!url) {
    const error = new Error('Job link is required');
    error.status = 400;
    throw error;
  }
  const meta = thread ? readJobMeta(thread) : {};
  const paused = (meta.replay_results || []).find((row) => row.status === 'paused');
  const key = paused && thread ? liveKeyFor(thread, { id: paused.profile_id }) : thread?.thread_id;
  const live = getLiveSession(key);
  if (live && !watchablePage(live.session?.page)) forgetLiveSession(key);
  const currentLive = getLiveSession(key);
  const submitted = await finishIfHeadedSubmitted(thread, currentLive?.session?.page, currentLive);
  if (submitted) return headedOpenResult(submitted.latest, submitted.url, { existing: true, submitted: true });
  const focused = await focusHeadedPage(currentLive);
  if (focused) return headedOpenResult(thread, url, { existing: true });
  if (meta.headed_cdp) {
    try {
      const session = await connectHeaded(meta.headed_cdp, { allowConfirmation: true });
      const confirmed = await finishIfHeadedSubmitted(thread, session?.page);
      if (confirmed) {
        try {
          await session.close?.();
        } catch {
          // The confirmation window is closed after the job finishes.
        }
        return headedOpenResult(confirmed.latest, confirmed.url, {
          existing: true,
          reconnected: true,
          submitted: true,
        });
      }
      if (usableFormPage(session?.page)) {
        rememberLiveSession(key, session);
        await focusHeadedPage({ session });
        return headedOpenResult(thread, url, { existing: true, reconnected: true });
      }
    } catch {
      // A dead debug port must not block restoring a new headed form.
    }
  }
  if (paused && thread) {
    return restorePausedReplay({
      thread, paused, url, applyForm, chat, run, skillsText,
    });
  }
  const headed = openPage(url, { session: thread?.thread_id || 'flow' });
  return headedOpenResult(thread, url, headed);
}

function headedOpenResult(thread, url, headed) {
  const latest = thread?.thread_id ? workflowModel.getThread(thread.thread_id) || thread : thread;
  const meta = latest ? readJobMeta(latest) : {};
  return {
    ok: true,
    job_url: url,
    thread_id: latest?.thread_id || null,
    headed: { ok: true, headed: true, url, ...headed },
    filled: null,
    latest,
    hitl: pendingHitl(latest, meta),
    nodes: nodeStates(latest),
    summary: summarizeThread(latest),
    next_action: nextAction(latest),
  };
}

async function restorePausedReplay({ thread, paused, url, applyForm, chat, run, skillsText }) {
  const applicant = profileModel.getProfileById(paused.profile_id);
  const template = thread.playbook_text || (thread.playbook_path && fs.existsSync(thread.playbook_path)
    ? fs.readFileSync(thread.playbook_path, 'utf8')
    : '');
  if (!applicant || !template) {
    return headedOpenResult(thread, url, {
      existing: false,
      message: 'The original headed form is already open. Use that Chrome window — a new page would be empty.',
    });
  }
  const playbook = bindPlaybook(template, applicant, savedAnswersFor(readJobMeta(thread), applicant.id));
  const skills = skillsText || (fs.existsSync(SKILLS_PATH()) ? fs.readFileSync(SKILLS_PATH(), 'utf8') : '');
  const restored = await runBoundReplay({
    thread, applicant, playbook, skills, chat, run, applyForm, restore: true,
  });
  const current = readJobMeta(thread);
  const results = (current.replay_results || []).map((row) => (
    Number(row.profile_id) === applicant.id ? restored : row
  ));
  if (!results.some((row) => Number(row.profile_id) === applicant.id)) results.push(restored);
  finishReplay(thread, current, results);
  return headedOpenResult(thread, url, { existing: true, restored: true });
}

async function focusHeadedPage(live) {
  const page = live?.session?.page;
  if (!usableFormPage(page)) return false;
  await Promise.resolve(page.bringToFront?.()).catch(() => {});
  await Promise.resolve(page.evaluate?.(() => window.focus())).catch(() => {});
  raiseChromeApp(live?.session?.pid || live?.session?.browser?.process?.()?.pid);
  return true;
}

function raiseChromeApp(pid) {
  if (process.env.NODE_TEST_CONTEXT) return;
  import('node:child_process').then(({ spawn }) => {
    const script = Number(pid)
      ? `tell application "System Events" to set frontmost of (first process whose unix id is ${Number(pid)}) to true`
      : 'tell application "Google Chrome" to activate';
    spawn('osascript', ['-e', script], { stdio: 'ignore', detached: true }).unref();
  }).catch(() => {});
}

export function pickResume({
  role,
  profileId,
  body,
  chooseFile = chooseResumeFile,
  attachFile,
  pageState,
}) {
  const thread = resolveOpenThread(body, role, profileId);
  if (!thread) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  const picked = chooseFile();
  if (!picked) {
    const error = new Error('Resume picker was cancelled');
    error.status = 400;
    throw error;
  }
  const linked = linkResumeToApplicant(thread, body, picked);
  if (body.attach === false || thread.current_step === 'resume' || linked?.current_step === 'resume') {
    return {
      ok: true,
      filename: path.basename(picked),
      resume: picked,
      parsed: linked.parsed,
      latest: linked.latest || thread,
      resume_step: pendingResume(linked.latest || thread, readJobMeta(thread)),
    };
  }
  const state = pageState ? pageState() : defaultPageState(thread.thread_id, '', 0, thread.job_url);
  const pending = pendingFileChooser(`${state.body || ''}\n${state.snapshot || ''}`);
  const attach = attachFile || ((opts) => pickRecordFile({
    session: opts.session,
    resume: opts.resume,
    pending,
    chooseFile: () => opts.resume,
  }));
  const result = attach({ session: thread.thread_id, resume: picked, pending });
  return {
    ok: true,
    filename: result.filename || path.basename(picked),
    resume: picked,
    latest: thread,
  };
}

export async function stopRecording({
  role,
  profileId,
  body,
  stopRecord,
  pageState,
  replayOthers: replayFn,
  chat = chatOllama,
}) {
  const ctx = collectStopRecording({
    role, profileId, body, stopRecord, pageState, replayFn,
  });
  let hitlQuestions = ctx.gaps;
  if (!ctx.confirmed && ctx.gaps.length) {
    hitlQuestions = await proposeTeacherHitl(ctx, chat);
  }
  const stillOpen = (hitlQuestions || []).filter((row) => !usableHitlValue(row.value));
  if (!ctx.confirmed && stillOpen.length && !hasUsableResume(ctx.teacher)) {
    return commitTeacherResume(ctx);
  }
  return commitStopRecording({ ...ctx, hitlQuestions: stillOpen });
}

function collectStopRecording({
  role, profileId, body, stopRecord, pageState, replayFn,
}) {
  const thread = resolveOpenThread(body, role, profileId);
  if (!thread) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  const stopped = (stopRecord || (() => defaultStopRecord(thread.thread_id)))();
  const state = (pageState || (() => defaultPageState(thread.thread_id, '', 0, thread.job_url)))();
  rememberFormSnapshot(thread, state);
  const teacher = profileFromThread(thread);
  const meta = readJobMeta(thread);
  const formSnapshot = formSnapshotFor(state, meta);
  const code = stopped?.code || stopped?.stdout || '';
  const questions = questionsFromForm({ snapshot: formSnapshot, code, profile: teacher });
  return {
    thread,
    teacher,
    meta,
    formSnapshot,
    questions,
    gaps: teacherGaps(questions, teacher),
    confirmed: isConfirmation(state),
    replayFn,
  };
}

async function proposeTeacherHitl(ctx, chat) {
  const resumePath = [ctx.teacher.default_resume, ctx.teacher.resume_path, ctx.meta.teacher_resume]
    .find((file) => usableResumePath(file));
  const proposed = await proposePlaybookAnswers({
    questions: ctx.gaps.map((row) => ({
      ...row,
      field: row.field || fieldForLabel(row.label),
      options: optionsForLabel(ctx.meta, row.label),
    })),
    profile: ctx.teacher,
    resumeText: extractResumeText(resumePath),
    chat,
  });
  persistFormAnswers(ctx.thread, ctx.teacher, proposed);
  return ctx.gaps.map((row) => {
    const value = proposed[row.label] || (isPlaybookToken(row.value) ? '' : String(row.value || ''));
    const field = row.field || fieldForLabel(row.label) || 'hitl';
    return {
      ...row,
      field,
      key: field !== 'hitl' ? `profile.${field}` : row.label,
      value,
      source: proposed[row.label] ? 'resume' : '',
      options: uniqueOptions(row.options, optionsForLabel(ctx.meta, row.label)),
    };
  });
}

function teacherGaps(questions, teacher) {
  const fields = profileFields(teacher);
  return (questions || []).filter((question) => {
    if (!question.required) return false;
    const value = String(question.value || '').trim();
    if (!value || value === '{{hitl}}') return true;
    const field = String(value).match(/\{\{profile\.([a-z0-9_]+)\}\}/i)?.[1];
    if (!field) return false;
    if (field === 'default_resume' || field === 'resume_path') return !usableResumePath(fields[field]);
    return !String(fields[field] || '').trim();
  });
}

function commitStopRecording({
  thread, teacher, meta, formSnapshot, questions, gaps, confirmed, replayFn, hitlQuestions,
}) {
  const unanswered = hitlQuestions || gaps;
  const playbook = renderTemplate({
    job: {
      job_title: thread.job_title,
      company: thread.company_name,
      job_url: thread.job_url,
    },
    questions,
    snapshot: formSnapshot,
  });
  const store = jobStore(thread.company_name, thread.job_url);
  fs.mkdirSync(store.dir, { recursive: true });
  fs.writeFileSync(store.playbookPath, playbook);
  const needsHitl = unanswered.length > 0 && !confirmed;
  const reviewed = unanswered.some((row) => usableHitlValue(row.value));
  const latest = workflowModel.upsertThread({
    threadId: thread.thread_id,
    companyName: thread.company_name,
    jobId: thread.job_id,
    profileId: thread.profile_id,
    mode: 'record',
    status: needsHitl ? 'paused' : (confirmed ? 'applied' : 'recorded'),
    errorText: needsHitl
      ? (reviewed
        ? 'Review answers from the resume and profile, then continue'
        : `Answer ${unanswered.length} missing question${unanswered.length === 1 ? '' : 's'}`)
      : '',
    screenshotPath: thread.screenshot_path || '',
    playbookPath: store.playbookPath,
    playbookText: playbook,
    familyLabel: thread.family_label || '',
    jobTitle: thread.job_title,
    jobUrl: thread.job_url,
    currentStep: needsHitl ? 'hitl' : 'playbook',
  });
  workflowModel.updateThreadQuestions(thread.thread_id, needsHitl ? unanswered : questions, needsHitl ? 'hitl' : 'playbook');
  if (confirmed && !needsHitl) {
    jobModel.setJobStatusByUrl(teacher.email, thread.job_url, 'applied');
  }
  persistFormAnswers(thread, teacher, valuesByLabel(formSnapshot), 'human');
  writeJson(store.metaPath, {
    ...readJobMeta(latest),
    playbook_path: store.playbookPath,
    recorded_at: new Date().toISOString(),
    teacher_confirmed: confirmed,
    teacher_hitl: needsHitl,
    form_snapshot: formSnapshot || meta.form_snapshot || '',
    form_options: mergeFormOptions(meta.form_options, optionsByLabel(formSnapshot || meta.form_snapshot || '')),
  });
  const replayed = replayFn ? replayFn() : null;
  releaseJobBrowsers(workflowModel.getThread(thread.thread_id) || latest);
  return {
    latest: workflowModel.getThread(thread.thread_id),
    confirmed,
    questions: needsHitl ? unanswered : questions,
    playbook,
    replayed,
    company: latest.company_name,
    summary: summarizeThread(latest),
    next_action: nextAction(latest),
    nodes: nodeStates(latest),
  };
}

export async function replayOthers({
  role,
  profileId,
  body,
  chat = chatOllama,
  runCli: run = runCli,
  applyForm = replayBoundForm,
  skillsText,
  wait = true,
}) {
  const thread = resolveOpenThread(body, role, profileId);
  if (!thread) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  const template = thread.playbook_text || (thread.playbook_path && fs.existsSync(thread.playbook_path)
    ? fs.readFileSync(thread.playbook_path, 'utf8')
    : '');
  if (!template) {
    const error = new Error('Record a playbook before replaying');
    error.status = 400;
    throw error;
  }
  const store = jobStore(thread.company_name, thread.job_url);
  let meta = readJobMeta(thread);
  if (Array.isArray(body.profile_ids)) {
    meta = {
      ...meta,
      replay_profile_ids: body.profile_ids.map(Number).filter((id) => id && id !== thread.profile_id),
    };
    writeJson(store.metaPath, meta);
  }
  const skills = skillsText || (fs.existsSync(SKILLS_PATH()) ? fs.readFileSync(SKILLS_PATH(), 'utf8') : '');
  const applicants = replayApplicants(meta, role, profileId);
  if (!wait) {
    const preview = applicants.map((applicant) => ({
      email: applicant.email,
      profile_id: applicant.id,
      status: 'running',
      progress: { turn: 0, last_command: 'starting' },
    }));
    const started = finishReplay(thread, meta, preview);
    const finished = startReplayJob(thread.thread_id, () => replayOthers({
      role, profileId, body, chat, runCli: run, applyForm, skillsText: skills, wait: true,
    }).catch((error) => failRunningReplay(thread, error)));
    return { ...started, finished };
  }
  const results = [];
  for (const applicant of applicants) {
    results.push(await runBoundReplay({
      thread,
      applicant,
      playbook: bindPlaybook(template, applicant, savedAnswersFor(meta, applicant.id)),
      skills,
      chat,
      run,
      applyForm,
    }));
  }
  return finishReplay(thread, meta, results);
}

export async function resumeHitl({
  role,
  profileId,
  body,
  chat = chatOllama,
  runCli: run = runCli,
  applyForm = replayBoundForm,
  skillsText,
  wait = true,
  pageState,
}) {
  const thread = resolveOpenThread(body, role, profileId);
  if (!thread) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  const watched = await resolveHitlWatch(thread, pageState);
  if (isWatchedConfirmation(watched)) {
    return finishHitlAsApplied(thread, watched);
  }
  const answers = Array.isArray(body.answers) ? body.answers : [];
  if (answers.some((row) => !usableHitlValue(row.value))) {
    const error = new Error('Answer every missing question to continue');
    error.status = 400;
    throw error;
  }
  const meta = readJobMeta(thread);
  const paused = (meta.replay_results || []).find((row) => row.status === 'paused');
  const targetId = Number(body.profile_id || paused?.profile_id || thread.profile_id);
  if (meta.teacher_hitl && targetId === thread.profile_id) {
    return finishTeacherHitl(thread, answers, meta);
  }
  const template = thread.playbook_text || (thread.playbook_path && fs.existsSync(thread.playbook_path)
    ? fs.readFileSync(thread.playbook_path, 'utf8')
    : '');
  const applicant = replayApplicants({ replay_profile_ids: [targetId] }, 'admin', profileId)[0];
  if (!applicant) {
    const error = new Error('Profile not found');
    error.status = 404;
    throw error;
  }
  const extras = {
    ...savedAnswersFor(meta, targetId),
    ...Object.fromEntries(answers.flatMap((row) => {
      const value = String(row.value || '').trim();
      return [row.key, row.field, row.label].filter(Boolean).map((key) => [key, value]);
    })),
  };
  persistFormAnswers(thread, applicant, Object.fromEntries(
    answers
      .filter((row) => usableHitlValue(row.value))
      .map((row) => [row.label || row.key, row.value]),
  ), 'human');
  const resumeFile = extras.default_resume || extras['profile.default_resume'] || extras.resume_path;
  if (resumeFile) {
    applicant = { ...applicant, default_resume: resumeFile, resume_path: resumeFile };
  }
  const playbook = bindPlaybook(template, applicant, extras);
  const skills = skillsText || (fs.existsSync(SKILLS_PATH()) ? fs.readFileSync(SKILLS_PATH(), 'utf8') : '');
  if (!wait) {
    const running = {
      email: applicant.email,
      profile_id: applicant.id,
      status: 'running',
      playbook,
      progress: { turn: 0, last_command: 'starting' },
    };
    const preview = (meta.replay_results || []).map((row) => (
      Number(row.profile_id) === applicant.id ? running : row
    ));
    if (!preview.some((row) => Number(row.profile_id) === applicant.id)) preview.push(running);
    const started = finishReplay(thread, meta, preview);
    const finished = startReplayJob(`${thread.thread_id}:hitl:${applicant.id}`, async () => {
      try {
        const applied = await runBoundReplay({
          thread, applicant, playbook, skills, chat, run, applyForm, restore: true,
        });
        const results = (readJobMeta(thread).replay_results || []).map((row) => (
          Number(row.profile_id) === applicant.id ? applied : row
        ));
        if (!results.some((row) => Number(row.profile_id) === applicant.id)) results.push(applied);
        return finishReplay(thread, readJobMeta(thread), results);
      } catch (error) {
        return failRunningReplay(thread, error);
      }
    });
    return { ...started, finished };
  }
  const applied = await runBoundReplay({
    thread, applicant, playbook, skills, chat, run, applyForm, restore: true,
  });
  const results = (meta.replay_results || []).map((row) => (
    Number(row.profile_id) === applicant.id ? applied : row
  ));
  if (!results.some((row) => Number(row.profile_id) === applicant.id)) results.push(applied);
  return finishReplay(thread, meta, results);
}

export function confirmAnswers({ role, profileId, body, fillPage = fillFromPlaybook }) {
  const thread = resolveOpenThread(body, role, profileId);
  if (!thread) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  const incoming = new Map((Array.isArray(body.answers) ? body.answers : []).map((row) => [
    normalizeLabel(row.label),
    row.value,
  ]));
  const questions = (thread.questions || []).map((question) => {
    const value = incoming.has(normalizeLabel(question.label))
      ? incoming.get(normalizeLabel(question.label))
      : question.value;
    return { ...question, value, source: String(value || '').trim() ? 'profile' : 'needed' };
  });
  const playbook = playbookFromQuestions({
    job_title: thread.job_title,
    company: thread.company_name,
    job_url: thread.job_url,
  }, questions);
  if (thread.playbook_path) {
    fs.mkdirSync(path.dirname(thread.playbook_path), { recursive: true });
    fs.writeFileSync(thread.playbook_path, playbook);
  }
  workflowModel.updateThreadPlaybook(thread.thread_id, playbook);
  workflowModel.updateThreadQuestions(thread.thread_id, questions, 'playbook');
  const filled = safeFill(fillPage, { ...thread, playbook_text: playbook });
  return {
    latest: workflowModel.getThread(thread.thread_id),
    filled,
    questions,
    company: thread.company_name,
    summary: summarizeThread(workflowModel.getThread(thread.thread_id)),
    next_action: nextAction(workflowModel.getThread(thread.thread_id)),
    nodes: nodeStates(workflowModel.getThread(thread.thread_id)),
  };
}

function unansweredFromSnapshot(snapshot, answered) {
  const have = new Set((answered || []).map((row) => normalizeLabel(row.label)));
  return extractQuestions(snapshot).filter((question) => !have.has(normalizeLabel(question.label)));
}

async function enrichFromResumeAndProfile({ thread, applicant, playbook, chat }) {
  const gaps = emptyPlaybookFields(playbook);
  if (!gaps.length) return {};
  const meta = readJobMeta(thread);
  const resumePath = [applicant.default_resume, applicant.resume_path]
    .find((file) => usableResumePath(file));
  const questions = gaps.map((row) => ({
    ...row,
    field: fieldForLabel(row.label),
    options: optionsForLabel(meta, row.label),
  }));
  const resumeText = extractResumeText(resumePath);
  const composed = composePlaybookAnswers({
    questions,
    profile: applicant,
    resumeText,
    memory: applicationAnswerModel.answersFor(applicant.id),
  });
  const leftover = questions.filter((row) => llmEligible(row, composed, { requiredOnly: false }));
  const llm = leftover.length
    ? await proposePlaybookAnswers({
      questions: leftover,
      profile: applicant,
      resumeText,
      chat,
    })
    : {};
  return { ...composed, ...llm };
}

async function proposeRemainingAnswers({ thread, applicant, remaining, chat }) {
  const meta = readJobMeta(thread);
  const resumePath = [applicant.default_resume, applicant.resume_path]
    .find((file) => usableResumePath(file));
  return proposePlaybookAnswers({
    questions: (remaining || []).map((row) => ({
      ...row,
      field: row.field || fieldForLabel(row.label),
      options: uniqueOptions(row.options, optionsForLabel(meta, row.label)),
    })),
    profile: applicant,
    resumeText: extractResumeText(resumePath),
    chat,
  });
}

function mergeRemainingIntoPlaybook(playbook, applicant, proposed) {
  const extras = extrasFromProposed(proposed);
  let next = bindPlaybook(playbook, applicant, extras);
  const have = new Set();
  for (const line of String(next).split('\n')) {
    const match = line.match(/^(.+?)\s+-\s+(fill|select|check|uncheck|attach|click)\s+-/i);
    if (match) have.add(normalizeLabel(match[1]));
  }
  const extraLines = [];
  for (const [label, value] of Object.entries(proposed || {})) {
    if (!String(value || '').trim() || have.has(normalizeLabel(label))) continue;
    extraLines.push(`${label} - select - ${value}`);
  }
  if (!extraLines.length) return next;
  return `${String(next).trimEnd()}\n${extraLines.join('\n')}\n`;
}

function extrasFromProposed(proposed = {}) {
  const extras = { ...proposed };
  for (const [label, value] of Object.entries(proposed)) {
    const field = fieldForLabel(label);
    if (field && field !== 'hitl') {
      extras[field] = value;
      extras[`profile.${field}`] = value;
    }
  }
  return extras;
}

function questionsFromProposed(proposed, meta = {}) {
  return Object.entries(proposed || {}).map(([label, value]) => {
    const field = fieldForLabel(label) || 'hitl';
    return {
      label,
      field,
      key: field !== 'hitl' ? `profile.${field}` : label,
      value: formatAnswerValue(value, field),
      source: 'resume',
      options: optionsForLabel(meta, label),
    };
  }).filter((row) => usableHitlValue(row.value));
}

function questionsFromRemaining(remaining, meta = {}, proposed = {}) {
  return (remaining || []).map((row) => {
    const field = row.field || fieldForLabel(row.label);
    const value = formatAnswerValue(proposed[row.label] || row.value || '', field);
    return {
      label: row.label,
      field: field || 'hitl',
      key: row.key || (field ? `profile.${field}` : row.label),
      options: uniqueOptions(row.options, optionsForLabel(meta, row.label)),
      attach: Boolean(row.attach) || /resume|cv/i.test(row.label || ''),
      value,
      source: value ? 'resume' : '',
    };
  });
}

function pauseForHitl(thread, applicant, questions) {
  const meta = readJobMeta(thread);
  questions = (questions || []).map((row) => ({
    ...row,
    options: uniqueOptions(row.options, optionsForLabel(meta, row.label)),
  }));
  const reviewed = questions.some((row) => usableHitlValue(row.value));
  const error = reviewed
    ? 'Review answers from the resume, profile, and LLM, then continue'
    : `Answer ${questions.length} missing question${questions.length === 1 ? '' : 's'}`;
  const replayId = `${slugCompany(thread.company_name)}:${thread.job_id || 'url'}:${applicant.id}:hitl`;
  workflowModel.upsertThread({
    threadId: replayId,
    companyName: thread.company_name,
    jobId: thread.job_id,
    profileId: applicant.id,
    mode: 'replay',
    status: 'paused',
    errorText: error,
    screenshotPath: '',
    playbookPath: thread.playbook_path,
    playbookText: thread.playbook_text,
    familyLabel: '',
    jobTitle: thread.job_title,
    jobUrl: thread.job_url,
    currentStep: 'hitl',
  });
  workflowModel.updateThreadQuestions(replayId, questions, 'hitl');
  return {
    email: applicant.email,
    profile_id: applicant.id,
    status: 'paused',
    current_step: 'hitl',
    questions,
    thread_id: replayId,
    error,
  };
}

function hasUsableResume(applicant) {
  return usableResumePath(applicant?.default_resume) || usableResumePath(applicant?.resume_path);
}

function pauseForResume(thread, applicant) {
  const replayId = `${slugCompany(thread.company_name)}:${thread.job_id || 'url'}:${applicant.id}:resume`;
  workflowModel.upsertThread({
    threadId: replayId,
    companyName: thread.company_name,
    jobId: thread.job_id,
    profileId: applicant.id,
    mode: 'replay',
    status: 'paused',
    errorText: 'Attach a resume from the desktop, then continue',
    screenshotPath: '',
    playbookPath: thread.playbook_path,
    playbookText: thread.playbook_text,
    familyLabel: '',
    jobTitle: thread.job_title,
    jobUrl: thread.job_url,
    currentStep: 'resume',
  });
  return {
    email: applicant.email,
    profile_id: applicant.id,
    status: 'paused',
    current_step: 'resume',
    thread_id: replayId,
    resume: applicant.default_resume || applicant.resume_path || '',
    error: 'Attach a resume from the desktop, then continue',
  };
}

function pendingResume(thread, meta) {
  const paused = (meta.replay_results || []).find((row) => (
    row.status === 'paused' && row.current_step === 'resume'
  ));
  const applicant = profileModel.getProfileById(paused?.profile_id || (thread?.current_step === 'resume' ? thread.profile_id : 0));
  if (!paused && thread?.current_step !== 'resume') return null;
  const file = applicant?.default_resume || applicant?.resume_path || paused?.resume || '';
  return {
    ...(paused || {}),
    profile_id: applicant?.id || paused?.profile_id || thread.profile_id,
    email: applicant?.email || paused?.email || '',
    form_url: thread?.job_url || meta.job_url || '',
    resume: file,
    filename: file ? path.basename(file) : '',
  };
}

function linkResumeToApplicant(thread, body, picked) {
  const meta = readJobMeta(thread);
  const paused = (meta.replay_results || []).find((row) => row.status === 'paused');
  const targetId = Number(body.profile_id || paused?.profile_id || thread.profile_id);
  const target = profileModel.getProfileById(targetId);
  if (!target?.email) return { parsed: {}, latest: thread };
  const saved = profileService.saveProfile(target.email, {
    ...target,
    default_resume: picked,
    resume_path: picked,
  });
  const parsed = proposeFromSources({
    questions: emptyPlaybookFields(thread.playbook_text || '').map((row) => ({
      ...row,
      field: fieldForLabel(row.label),
    })),
    profile: saved,
    resumeText: extractResumeText(picked),
  });
  persistFormAnswers(thread, saved, parsed);
  return { parsed, latest: workflowModel.getThread(thread.thread_id) || thread };
}

function commitTeacherResume(ctx) {
  const latest = workflowModel.upsertThread({
    threadId: ctx.thread.thread_id,
    companyName: ctx.thread.company_name,
    jobId: ctx.thread.job_id,
    profileId: ctx.thread.profile_id,
    mode: 'record',
    status: 'paused',
    errorText: 'Attach a resume from the desktop, then continue',
    screenshotPath: ctx.thread.screenshot_path || '',
    playbookPath: ctx.thread.playbook_path,
    playbookText: ctx.thread.playbook_text,
    familyLabel: ctx.thread.family_label || '',
    jobTitle: ctx.thread.job_title,
    jobUrl: ctx.thread.job_url,
    currentStep: 'resume',
  });
  return {
    latest,
    confirmed: ctx.confirmed,
    questions: [],
    playbook: ctx.thread.playbook_text || '',
    resume: pendingResume(latest, readJobMeta(latest)),
    company: latest.company_name,
    nodes: nodeStates(latest),
  };
}

export async function continueResume({
  role,
  profileId,
  body,
  chat = chatDeepSeek,
  runCli: run = runCli,
  applyForm = replayBoundForm,
  skillsText,
  wait = true,
}) {
  const thread = resolveOpenThread(body, role, profileId);
  if (!thread) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  const meta = readJobMeta(thread);
  const paused = (meta.replay_results || []).find((row) => (
    row.status === 'paused' && row.current_step === 'resume'
  )) || (meta.replay_results || []).find((row) => row.status === 'paused');
  const targetId = Number(body.profile_id || paused?.profile_id || thread.profile_id);
  let applicant = (replayApplicants({ replay_profile_ids: [targetId] }, 'admin', profileId)[0]
    || profileModel.getProfileById(targetId));
  const resume = body.resume || applicant?.default_resume || applicant?.resume_path;
  if (!usableResumePath(resume)) {
    const error = new Error('Choose a resume from the desktop first');
    error.status = 400;
    throw error;
  }
  applicant = profileService.saveProfile(applicant.email, {
    ...applicant,
    default_resume: resume,
    resume_path: resume,
  });
  const template = thread.playbook_text || (thread.playbook_path && fs.existsSync(thread.playbook_path)
    ? fs.readFileSync(thread.playbook_path, 'utf8')
    : '');
  const playbook = bindPlaybook(template, applicant, savedAnswersFor(meta, applicant.id));
  const skills = skillsText || (fs.existsSync(SKILLS_PATH()) ? fs.readFileSync(SKILLS_PATH(), 'utf8') : '');
  const applied = await runBoundReplay({
    thread, applicant, playbook, skills, chat, run, applyForm, reviewRemaining: true,
  });
  const results = (readJobMeta(thread).replay_results || []).map((row) => (
    Number(row.profile_id) === applicant.id ? applied : row
  ));
  if (!results.some((row) => Number(row.profile_id) === applicant.id)) results.push(applied);
  return finishReplay(thread, readJobMeta(thread), results);
}

async function runBoundReplay({
  thread, applicant, playbook, skills, chat, run, applyForm = replayBoundForm, restore = false, reviewRemaining = false,
}) {
  applicant = profileModel.getProfileById(applicant.id) || applicant;
  const boundPath = boundPlaybookPath(thread, applicant.id);
  fs.mkdirSync(path.dirname(boundPath), { recursive: true });
  fs.writeFileSync(boundPath, playbook);
  const replayId = `${slugCompany(thread.company_name)}:${thread.job_id || 'url'}:${applicant.id}:${Date.now()}`;
  workflowModel.upsertThread({
    threadId: replayId,
    companyName: thread.company_name,
    jobId: thread.job_id,
    profileId: applicant.id,
    mode: 'replay',
    status: 'running',
    errorText: '',
    screenshotPath: '',
    playbookPath: boundPath,
    playbookText: playbook,
    familyLabel: '',
    jobTitle: thread.job_title,
    jobUrl: thread.job_url,
    currentStep: 'replay',
  });
  if (!restore && !hasUsableResume(applicant)) {
    const paused = pauseForResume(thread, applicant);
    workflowModel.upsertThread({
      ...threadFields(workflowModel.getThread(replayId) || paused),
      status: 'paused',
      errorText: paused.error,
      currentStep: 'resume',
    });
    return { ...paused, playbook };
  }
  const proposed = restore
    ? {}
    : await enrichFromResumeAndProfile({ thread, applicant, playbook, chat });
  if (Object.keys(proposed).length) {
    playbook = bindPlaybook(playbook, applicant, extrasFromProposed(proposed));
    fs.writeFileSync(boundPath, playbook);
    persistFormAnswers(thread, applicant, proposed);
  }
  const liveKey = liveKeyFor(thread, applicant);
  const debugPort = 9300 + (Number(applicant.id) % 500);
  setFillStage(thread, 'profile', 'Filling from resume and profile');
  let outcome;
  try {
    const live = getLiveSession(liveKey);
    const reusable = usableFormPage(live?.session?.page);
    if (live && !reusable) forgetLiveSession(liveKey);
    outcome = await applyForm({
      playbook,
      headed: true,
      liveKey,
      debugPort,
      submit: false,
      probe: Boolean(reviewRemaining),
      reusePage: reusable,
      pageFactory: reusable ? async () => live.session : undefined,
      onBrowser: ({ cdp }) => persistHeadedCdp(thread, cdp, liveKey),
      chat,
      onProgress: (event) => patchReplayProgress(thread, applicant, event),
    });
  } catch (error) {
    outcome = { ok: false, confirmed: false, output: error.message, remaining: error.remaining };
  }
  if (outcome.remaining?.length && !restore) {
    const remaining = outcome.remaining;
    setFillStage(thread, 'llm', 'Filling remaining questions with DeepSeek');
    const remainingAnswers = await proposeRemainingAnswers({
      thread, applicant, remaining, chat,
    });
    if (Object.keys(remainingAnswers).length) {
      playbook = mergeRemainingIntoPlaybook(playbook, applicant, remainingAnswers);
      fs.writeFileSync(boundPath, playbook);
      persistFormAnswers(thread, applicant, remainingAnswers);
      try {
        const after = getLiveSession(liveKey);
        const stillOpen = usableFormPage(after?.session?.page);
        await applyForm({
          playbook,
          headed: true,
          liveKey,
          debugPort,
          submit: false,
          probe: Boolean(reviewRemaining),
          reusePage: stillOpen,
          pageFactory: stillOpen ? async () => after.session : undefined,
          onBrowser: ({ cdp }) => persistHeadedCdp(thread, cdp, liveKey),
          chat,
          onProgress: (event) => patchReplayProgress(thread, applicant, event),
        });
      } catch {
        // Keep the original remaining questions for human review.
      }
    }
    setFillStage(thread, 'finish', 'Waiting for you to review answers');
    const paused = pauseForHitl(
      thread,
      applicant,
      questionsFromRemaining(remaining, readJobMeta(thread), remainingAnswers),
    );
    workflowModel.upsertThread({
      ...threadFields(workflowModel.getThread(replayId) || paused),
      status: 'paused',
      errorText: paused.error,
      currentStep: 'hitl',
    });
    return {
      ...paused,
      playbook,
      error: paused.error,
    };
  }
  if (outcome.confirmed) {
    setFillStage(thread, 'finish', 'Submitted');
    workflowModel.updateThreadStatus(replayId, 'applied');
    workflowModel.updateThreadStep(replayId, 'done');
    jobModel.setJobStatusByUrl(applicant.email, thread.job_url, 'applied');
    closeLiveSession(liveKey);
    closeHeadedSession({ session: liveKey });
    return {
      email: applicant.email,
      profile_id: applicant.id,
      status: 'applied',
      playbook,
      thread_id: replayId,
      error: '',
    };
  }
  if (restore || outcome.dryRun) {
    const previous = (readJobMeta(thread).replay_results || []).find((row) => (
      Number(row.profile_id) === applicant.id && Array.isArray(row.questions) && row.questions.length
    ));
    const paused = pauseForHitl(thread, applicant, previous?.questions || []);
    workflowModel.upsertThread({
      ...threadFields(workflowModel.getThread(replayId) || paused),
      status: 'paused',
      errorText: paused.questions.length
        ? `Fill ${paused.questions.length} remaining required field${paused.questions.length === 1 ? '' : 's'} in the headed form`
        : 'Review the headed form, then continue',
      currentStep: 'hitl',
    });
    return { ...paused, playbook, error: paused.error };
  }
  const reason = String(outcome.output || '').trim() || 'Confirmation was not seen';
  const paused = pauseForHitl(thread, applicant, hitlFromReplayError(reason, readJobMeta(thread)));
  workflowModel.upsertThread({
    ...threadFields(workflowModel.getThread(replayId) || paused),
    status: 'paused',
    errorText: reason,
    currentStep: 'hitl',
  });
  return {
    ...paused,
    playbook,
    error: reason,
  };
}

function hitlFromReplayError(output, meta = {}) {
  const text = String(output || '').trim() || 'Apply failed';
  if (/resume|cv|attach/i.test(text) && !/Could not select/i.test(text)) {
    return [{
      label: 'Resume/CV',
      field: 'default_resume',
      key: 'profile.default_resume',
      attach: true,
      value: '',
      error: text,
    }];
  }
  const select = text.match(/Could not select (.+?) \(wanted (.*?)(?:; options (.*))?\)\s*$/i);
  if (select) {
    const label = select[1].trim();
    const field = fieldForLabel(label);
    return [{
      label,
      field: field || 'hitl',
      key: field ? `profile.${field}` : label,
      options: uniqueOptions(parseOptionList(select[3]), optionsForLabel(meta, label)),
      value: '',
      error: text,
      action: 'select',
    }];
  }
  return [{
    label: 'Fix this apply error in the headed form, then type continue',
    field: 'hitl',
    key: 'hitl.fix',
    value: '',
    error: text,
  }];
}

function parseOptionList(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const parts = raw.includes(' | ') ? raw.split(/\s*\|\s*/) : raw.split(/,\s*/);
  return parts.map((row) => row.trim()).filter(Boolean);
}

function asOptionList(value) {
  if (Array.isArray(value)) return value.map((row) => String(row || '').trim()).filter(Boolean);
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return [];
}

function uniqueOptions(...lists) {
  const out = [];
  for (const list of lists) {
    for (const row of asOptionList(list)) {
      if (!out.includes(row)) out.push(row);
    }
  }
  return out;
}

function optionsForLabel(meta, label) {
  const map = mergeFormOptions(meta?.form_options, optionsByLabel(meta?.form_snapshot));
  const want = String(label || '').replace(/\*+$/g, '').trim().toLowerCase();
  const match = Object.entries(map).find(([key]) => (
    String(key).replace(/\*+$/g, '').trim().toLowerCase() === want
  ));
  return match?.[1] || [];
}

function patchReplayProgress(thread, applicant, event) {
  const store = jobStore(thread.company_name, thread.job_url);
  const meta = readJobMeta(thread);
  const stage = event.fill_stage
    || (/submit/i.test(event.last_command || '') ? 'submit' : meta.fill_stage);
  const results = (meta.replay_results || []).map((row) => (
    Number(row.profile_id) === applicant.id
      ? { ...row, status: 'running', progress: { turn: event.turn, last_command: event.last_command, fill_stage: stage } }
      : row
  ));
  writeJson(store.metaPath, {
    ...meta,
    fill_stage: stage,
    fill_detail: event.last_command || meta.fill_detail,
    fill_heartbeat_at: new Date().toISOString(),
    replay_results: results,
  });
}

function setFillStage(thread, stage, detail = '') {
  const store = jobStore(thread.company_name, thread.job_url);
  const meta = readJobMeta(thread);
  writeJson(store.metaPath, {
    ...meta,
    fill_stage: stage,
    fill_detail: detail,
    fill_heartbeat_at: new Date().toISOString(),
  });
}

function pulseHumanWait(thread, meta) {
  if (!thread || meta.teacher_fill_running) return meta;
  const waiting = meta.teacher_fill_done
    || meta.fill_stage === 'finish'
    || thread.current_step === 'hitl'
    || thread.status === 'paused';
  if (!waiting) return meta;
  const existing = String(meta.fill_detail || '').trim();
  if (/stalled/i.test(existing)) {
    setFillStage(thread, 'finish', existing);
    return readJobMeta(thread);
  }
  const leftover = String(pendingHitl(thread, meta)?.questions?.[0]?.label || '').trim();
  const detail = leftover && !/left for you|watching the headed page/i.test(existing)
    ? `Waiting for you on: ${leftover}`
    : (existing || FILL_WATCHING_DETAIL);
  setFillStage(thread, 'finish', detail);
  return readJobMeta(thread);
}

function failRunningReplay(thread, error) {
  const meta = readJobMeta(thread);
  const reason = String(error?.message || error || 'Replay did not start the headed form');
  const results = (meta.replay_results || []).map((row) => {
    if (row.status !== 'running') return row;
    const applicant = profileModel.getProfileById(row.profile_id) || {
      id: row.profile_id,
      email: row.email,
    };
    return {
      ...pauseForHitl(thread, applicant, hitlFromReplayError(reason, meta)),
      playbook: row.playbook,
      error: reason,
    };
  });
  return finishReplay(thread, meta, results);
}

function finishReplay(thread, meta, results) {
  const store = jobStore(thread.company_name, thread.job_url);
  const paused = results.find((row) => row.status === 'paused');
  const running = results.find((row) => row.status === 'running');
  const allApplied = results.length > 0 && results.every((row) => row.status === 'applied');
  const current = readJobMeta(thread);
  writeJson(store.metaPath, {
    ...meta,
    ...current,
    replay_results: results,
    teacher_hitl: false,
    headed_cdp: current.headed_cdp || meta.headed_cdp,
    live_key: current.live_key || meta.live_key,
  });
  workflowModel.upsertThread({
    ...threadFields(thread),
    playbookText: thread.playbook_text,
    playbookPath: thread.playbook_path,
    status: paused ? 'paused' : (running ? 'running' : (allApplied || thread.status === 'applied' ? 'applied' : 'recorded')),
    errorText: paused ? paused.error : '',
    currentStep: paused ? (paused.current_step || 'hitl') : (running ? 'replay' : 'done'),
  });
  const latest = workflowModel.getThread(thread.thread_id);
  releaseJobBrowsers(latest);
  const nextMeta = readJobMeta(thread);
  return {
    results,
    latest,
    fill_progress: fillProgress(nextMeta, latest),
    hitl: paused?.current_step === 'resume' ? null : paused || null,
    resume: paused?.current_step === 'resume' ? pendingResume(latest, nextMeta) : null,
    nodes: nodeStates(latest),
  };
}

function finishTeacherHitl(thread, answers, meta) {
  const teacher = profileFromThread(thread);
  persistFormAnswers(thread, teacher, Object.fromEntries(
    (answers || [])
      .filter((row) => usableHitlValue(row.value))
      .map((row) => [row.label || row.key, row.value]),
  ));
  const incoming = new Map(answers.map((row) => [normalizeLabel(row.label || row.key), row.value]));
  const existing = (thread.questions || []).map((question) => ({
    ...question,
    value: incoming.get(normalizeLabel(question.label))
      || incoming.get(normalizeLabel(question.key))
      || question.value,
  }));
  const questions = templatizeQuestions(existing, teacher);
  const playbook = renderTemplate({
    job: {
      job_title: thread.job_title,
      company: thread.company_name,
      job_url: thread.job_url,
    },
    questions,
  });
  if (thread.playbook_path) {
    fs.mkdirSync(path.dirname(thread.playbook_path), { recursive: true });
    fs.writeFileSync(thread.playbook_path, playbook);
  }
  const store = jobStore(thread.company_name, thread.job_url);
  writeJson(store.metaPath, { ...meta, teacher_hitl: false, playbook_path: thread.playbook_path });
  workflowModel.upsertThread({
    ...threadFields(thread),
    playbookText: playbook,
    playbookPath: thread.playbook_path,
    status: meta.teacher_confirmed ? 'applied' : 'recorded',
    errorText: '',
    currentStep: 'playbook',
  });
  workflowModel.updateThreadQuestions(thread.thread_id, questions, 'playbook');
  const latest = workflowModel.getThread(thread.thread_id);
  return {
    latest,
    playbook,
    questions,
    results: meta.replay_results || [],
    nodes: nodeStates(latest),
  };
}

function pendingHitl(thread, meta) {
  const paused = (meta.replay_results || []).find((row) => (
    row.status === 'paused' && row.current_step !== 'resume'
  ));
  if (paused) {
    const error = paused.error || paused.questions?.[0]?.error || '';
    const questions = paused.questions?.some((row) => row.key === 'hitl.fix') && /Could not select/i.test(error)
      ? hitlFromReplayError(error, meta)
      : cleanHitlQuestions(paused.questions);
    const reviewed = questions.some((row) => usableHitlValue(row.value));
    return {
      ...paused,
      form_url: thread?.job_url || meta.job_url || '',
      error: reviewed
        ? 'Review answers from the resume and profile, then continue'
        : 'Fill the missing fields in the headed form. This page only watches and saves them.',
      questions: questions.map((row) => ({
        ...row,
        options: uniqueOptions(row.options, optionsForLabel(meta, row.label)),
      })),
    };
  }
  if (thread?.current_step === 'hitl') {
    const questions = teacherHitlQuestions(thread.questions).map((row) => ({
      ...row,
      options: uniqueOptions(row.options, optionsForLabel(meta, row.label)),
    }));
    if (!questions.length) return null;
    const reviewed = questions.some((row) => usableHitlValue(row.value));
    return {
      profile_id: thread.profile_id,
      email: profileFromThread(thread).email,
      form_url: thread.job_url || meta.job_url || '',
      error: reviewed
        ? 'Review answers from the resume and profile, then continue'
        : 'Fill the missing fields in the headed form. This page only watches and saves them.',
      questions,
    };
  }
  return null;
}

function isPlaybookToken(value) {
  return /\{\{(?:profile\.[a-z0-9_]+|hitl)\}\}/i.test(String(value || ''));
}

function usableHitlValue(value) {
  const text = String(value || '').trim();
  return Boolean(text) && !isPlaybookToken(text);
}

function cleanHitlQuestions(questions = []) {
  return (questions || []).map((row) => ({
    ...row,
    value: isPlaybookToken(row.value) ? '' : String(row.value || ''),
  }));
}

function teacherHitlQuestions(questions = []) {
  return cleanHitlQuestions(questions).filter((row) => String(row.label || '').trim());
}

function maybeFinishRecording(thread, watchPage) {
  try {
    const state = (watchPage || (() => defaultPageState(thread.thread_id, '', 0, thread.job_url)))();
    if (!isConfirmation(state)) return thread;
    const ctx = collectStopRecording({
      role: 'admin',
      profileId: thread.profile_id,
      body: { thread_id: thread.thread_id },
      pageState: () => state,
      replayFn: () => [],
      stopRecord: process.env.NODE_TEST_CONTEXT ? () => ({ code: '' }) : undefined,
    });
    return commitStopRecording({ ...ctx, hitlQuestions: ctx.gaps }).latest;
  } catch {
    return thread;
  }
}

function staleFillRunning(meta, now = Date.now()) {
  if (!meta?.teacher_fill_running) return false;
  const beat = Date.parse(meta.fill_heartbeat_at || '');
  if (!Number.isFinite(beat)) return true;
  return now - beat >= FILL_STALE_RUNNING_MS;
}

function queueTeacherPrefill(thread, watched, fillPage, { chat, applyForm, llmTimeoutMs } = {}) {
  if (process.env.NODE_TEST_CONTEXT && !fillPage && !applyForm) return Promise.resolve();
  const store = jobStore(thread.company_name, thread.job_url);
  let meta = readJobMeta(thread);
  if (staleFillRunning(meta)) {
    if (meta.teacher_fill_retried) {
      writeJson(store.metaPath, {
        ...meta,
        teacher_fill_running: false,
        teacher_fill_done: true,
        fill_stage: 'finish',
        fill_detail: 'Fill stalled — review the headed form',
        fill_heartbeat_at: new Date().toISOString(),
      });
      return Promise.resolve();
    }
    writeJson(store.metaPath, {
      ...meta,
      teacher_fill_running: false,
      teacher_fill_retried: true,
      fill_heartbeat_at: new Date().toISOString(),
    });
    meta = readJobMeta(thread);
  }
  if (meta.teacher_fill_done) {
    setFillStage(thread, 'finish', meta.fill_detail || FILL_WATCHING_DETAIL);
    return Promise.resolve();
  }
  if (meta.teacher_fill_running) return Promise.resolve();
  const snapshot = watched?.form_snapshot || watched?.snapshot || '';
  if (!extractQuestions(snapshot).length) {
    setFillStage(
      thread,
      'open',
      watched?.switched
        ? 'Switching to the application tab'
        : 'Waiting for the application form to appear',
    );
    return Promise.resolve();
  }
  const teacher = profileFromThread(thread);
  const passport = passportCompleteness(teacher);
  if (!passport.ready) {
    setFillStage(thread, 'open', `${passport.label} — finish Profile`);
    return Promise.resolve();
  }
  return fillTeacherPlaybook(thread, teacher, {
    snapshot,
    fillPage,
    applyForm: applyForm || replayBoundForm,
    chat,
    llmTimeoutMs,
  });
}

async function fillTeacherPlaybook(thread, teacher, {
  snapshot, fillPage, applyForm, chat = chatDeepSeek, llmTimeoutMs,
}) {
  const store = jobStore(thread.company_name, thread.job_url);
  writeJson(store.metaPath, {
    ...readJobMeta(thread),
    teacher_fill_running: true,
    fill_heartbeat_at: new Date().toISOString(),
  });
  const job = {
    job_title: thread.job_title,
    company: thread.company_name,
    job_url: thread.job_url,
  };
  const finish = (detail = FILL_WATCHING_DETAIL) => {
    writeJson(store.metaPath, {
      ...readJobMeta(thread),
      teacher_prefilled: true,
      teacher_fill_running: false,
      teacher_fill_done: true,
      fill_stage: 'finish',
      fill_detail: detail,
      fill_heartbeat_at: new Date().toISOString(),
    });
  };
  let lastDetail = '';
  try {
    setFillStage(thread, 'playbook', 'Building playbook from the form');
    const drafted = draftPlaybook({ job, snapshot });
    fs.mkdirSync(store.dir, { recursive: true });
    fs.writeFileSync(store.playbookPath, drafted.playbook);
    setFillStage(thread, 'profile', 'Filling from resume and profile');
    const resumePath = [teacher.default_resume, teacher.resume_path, readJobMeta(thread).teacher_resume]
      .find((file) => usableResumePath(file));
    const resumeText = extractResumeText(resumePath);
    const composed = composePlaybookAnswers({
      questions: drafted.questions,
      profile: teacher,
      resumeText,
      memory: applicationAnswerModel.answersFor(teacher.id),
    });
    persistFormAnswers(thread, teacher, composed, 'profile');
    const leftover = drafted.questions.filter((row) => llmEligible(row, composed, { requiredOnly: true }));
    let llmAnswers = {};
    if (leftover.length) {
      setFillStage(
        thread,
        'llm',
        `Asking DeepSeek about ${leftover.length} leftover question${leftover.length === 1 ? '' : 's'}`,
      );
      try {
        llmAnswers = await withTimeout(
          proposePlaybookAnswers({
            questions: leftover,
            profile: teacher,
            resumeText,
            chat,
          }),
          llmTimeoutMs ?? FILL_LLM_TIMEOUT_MS,
          'LLM skipped leftover; left on the page',
        );
      } catch {
        llmAnswers = {};
        setFillStage(thread, 'llm', 'LLM skipped leftover; left on the page');
      }
      persistFormAnswers(thread, teacher, llmAnswers, 'llm');
    }
    const answers = { ...composed, ...llmAnswers };
    const storedQuestions = drafted.questions.map((row) => {
      const field = row.field || fieldForLabel(row.label);
      let value = '';
      if (field && field !== 'hitl') value = `{{profile.${field}}}`;
      else if (row.required) value = '{{hitl}}';
      else value = answers[row.label] || '';
      return { ...row, value, raw_value: answers[row.label] || '' };
    });
    const template = renderTemplate({ job, questions: storedQuestions, snapshot });
    fs.writeFileSync(store.playbookPath, template);
    workflowModel.upsertThread({
      ...threadFields(thread),
      playbookText: template,
      playbookPath: store.playbookPath,
      status: 'recording',
      currentStep: 'record',
    });
    const bound = bindPlaybook(template, teacher, extrasFromProposed(answers));
    const total = parsePlaybookAnswers(bound).length;
    lastDetail = `Filling the live form · 0/${total || 0}`;
    setFillStage(thread, 'live', lastDetail);
    const onProgress = (event) => {
      lastDetail = liveFillDetail(event, total);
      setFillStage(thread, 'live', lastDetail);
    };
    const pulse = setInterval(() => {
      setFillStage(thread, 'live', lastDetail || 'Filling the live form');
    }, 2000);
    pulse.unref?.();
    try {
      const fill = fillPage || ((opts) => liveFillFromPlaybook(thread, opts.playbook, applyForm, opts.onProgress));
      await Promise.resolve(fill({
        session: thread.thread_id,
        playbook: bound,
        submit: false,
        onProgress,
      }));
    } catch (error) {
      const message = String(error?.message || '');
      const match = message.match(/Could not select ([^(]+)/i);
      lastDetail = match
        ? `Could not match ${match[1].trim()} — left for you`
        : (lastDetail || 'Could not match a field — left for you');
      setFillStage(thread, 'live', lastDetail);
    } finally {
      clearInterval(pulse);
    }
    finish(
      /left for you/i.test(lastDetail)
        ? `${lastDetail} · watching the headed page`
        : FILL_WATCHING_DETAIL,
    );
  } catch {
    finish('Playbook fill stopped; review the headed form');
  }
}

function liveFillDetail(event = {}, total = 0) {
  const command = String(event.last_command || '').trim();
  if (/left for you/i.test(command)) return command;
  const label = command.replace(/^(fill|select|check|uncheck|attach)\s+/i, '').trim() || 'field';
  const turn = Number(event.turn) || 0;
  return total ? `Filling ${label} · ${turn}/${total}` : `Filling ${label} · ${turn}`;
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
      timer.unref?.();
    }),
  ]);
}

function defaultRecordPage({ session, resume }) {
  const started = runCli(session ? [`-s=${session}`, 'recording-start'] : ['recording-start']);
  armRecordUploads({ session, resume });
  return started;
}

function defaultStopRecord(session) {
  return runCli(session ? [`-s=${session}`, 'recording-stop'] : ['recording-stop']);
}

function defaultPageState(session, resume, depth = 0, jobUrl = '') {
  const page = snapshotFormPage({ session, run: runCli, jobUrl });
  const output = `${page.body || page.snapshot || ''}`;
  if (depth < 3 && fulfillRecordChooser({ session, resume, output, run: runCli }).ok) {
    return defaultPageState(session, resume, depth + 1, jobUrl);
  }
  return page;
}

function safeFill(fillPage, thread) {
  try {
    return fillPage({
      session: thread.thread_id,
      playbook: thread.playbook_text,
    }) || { ok: true, filled: [] };
  } catch (error) {
    return { ok: false, filled: [], error: error.message };
  }
}

function resolveOpenThread(body, role, profileId) {
  if (!body.thread_id) return null;
  const thread = workflowModel.getThread(body.thread_id);
  if (!thread) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  if (!isAdmin(role) && thread.profile_id !== profileId) {
    const error = new Error('Thread not found');
    error.status = 404;
    throw error;
  }
  return thread;
}

function selectableProfiles(admin, profileId, profileEmail) {
  if (admin) return profileService.listCustomers();
  const rows = profileModel.listProfilesDetailed().map(attachPassport);
  return rows.filter((row) => row.id === profileId || row.email === profileEmail);
}

function llmEligible(row, answers = {}, { requiredOnly = false } = {}) {
  if (String(answers[row.label] || '').trim()) return false;
  if (requiredOnly && !row.required) return false;
  if (llmShouldSkip(row.label, row.field || fieldForLabel(row.label))) return false;
  return true;
}

async function liveFillFromPlaybook(thread, playbook, applyForm = replayBoundForm, onProgress) {
  const liveKey = thread.thread_id;
  const live = getLiveSession(liveKey);
  let reusable = usableFormPage(live?.session?.page);
  if (live && !reusable) forgetLiveSession(liveKey);
  if (!reusable) {
    const cdp = readJobMeta(thread).headed_cdp;
    if (cdp) {
      const session = await connectHeadedBrowser(cdp).catch(() => null);
      if (session?.page) {
        rememberLiveSession(liveKey, session);
        reusable = true;
      }
    }
  }
  const current = getLiveSession(liveKey);
  return applyForm({
    playbook,
    headed: true,
    submit: false,
    liveKey,
    reusePage: Boolean(reusable && current),
    pageFactory: reusable && current ? async () => current.session : undefined,
    onBrowser: ({ cdp }) => persistHeadedCdp(thread, cdp, liveKey),
    onProgress,
  });
}

function candidateJobs(profileEmail, admin) {
  return JOB_SOURCES.flatMap((source) => (
    (admin ? jobModel.listJobsBySource(source, 80) : jobModel.listJobs(source, profileEmail, 80)).map((row) => ({
      id: row.id,
      title: row.job_title,
      job_title: row.job_title,
      company: row.company,
      url: row.job_url,
      job_url: row.job_url,
      status: row.status,
      source,
      profile_email: row.profile_email,
    }))
  ));
}

function resolveJob(body, profileEmail, admin) {
  if (body.job_id) {
    const row = jobModel.getJob(Number(body.job_id));
    if (!row) {
      const error = new Error('Job not found');
      error.status = 404;
      throw error;
    }
    if (!admin && row.profile_email !== profileEmail) {
      const error = new Error('Job not found');
      error.status = 404;
      throw error;
    }
    return {
      job_id: row.id,
      job_title: body.job_title || row.job_title,
      job_url: body.job_url || row.job_url,
      company: companyFromInput(body.company || row.company, body.job_url || row.job_url),
    };
  }
  return {
    job_id: null,
    job_title: String(body.job_title || '').trim(),
    job_url: String(body.job_url || '').trim(),
    company: companyFromInput(body.company, body.job_url),
  };
}

function applicantIdsFromBody(body) {
  const teacherId = Number(body?.teacher_profile_id || 0);
  if (teacherId) {
    const replay = Array.isArray(body.replay_profile_ids)
      ? body.replay_profile_ids.map(Number).filter((id) => id && id !== teacherId)
      : [];
    return [teacherId, ...replay];
  }
  return Array.isArray(body?.profile_ids) ? body.profile_ids.map(Number).filter(Boolean) : [];
}

function resolveApplicants(body, role, profileId, profileEmail) {
  const self = profileModel.getProfile(profileEmail);
  if (!isAdmin(role)) return self ? [self] : [];
  const ids = applicantIdsFromBody(body);
  if (!ids.length) return self ? [self] : [];
  return ids.map((id) => profileModel.getProfileById(id)).filter(Boolean);
}

function replayApplicants(meta, role, profileId) {
  const ids = Array.isArray(meta.replay_profile_ids) ? meta.replay_profile_ids : [];
  return ids.map((id) => profileModel.getProfileById(id)).filter((row) => (
    row && (isAdmin(role) || row.id === profileId)
  ));
}

function createTeacherThread(job, applicant, playbookPath) {
  const company = job.company;
  const threadId = `${slugCompany(company)}:${job.job_id || 'url'}:${applicant.id}:${Date.now()}`;
  fs.mkdirSync(path.dirname(playbookPath), { recursive: true });
  return workflowModel.upsertThread({
    threadId,
    companyName: company,
    jobId: job.job_id,
    profileId: applicant.id,
    mode: 'record',
    status: 'recording',
    errorText: '',
    screenshotPath: '',
    playbookPath,
    playbookText: '',
    familyLabel: '',
    jobTitle: job.job_title,
    jobUrl: job.job_url,
    currentStep: 'record',
  });
}

function jobStore(company, jobUrl) {
  const hash = createHash('sha256').update(String(jobUrl || '')).digest('hex').slice(0, 12);
  const dir = path.join(config.dataDir, 'workflows', slugCompany(company), 'jobs', hash);
  fs.mkdirSync(dir, { recursive: true });
  return {
    dir,
    hash,
    playbookPath: path.join(dir, 'playbook.md'),
    metaPath: path.join(dir, 'meta.json'),
  };
}

function readJobMeta(thread) {
  const store = jobStore(thread.company_name, thread.job_url);
  return readJson(store.metaPath, {});
}

function rememberFormSnapshot(thread, state) {
  if (!thread || !state?.snapshot || isConfirmation(state)) return;
  if (!extractQuestions(state.snapshot).length) return;
  const store = jobStore(thread.company_name, thread.job_url);
  const current = readJobMeta(thread);
  writeJson(store.metaPath, {
    ...current,
    form_snapshot: state.snapshot,
    form_url: state.url || '',
    form_title: state.title || '',
    form_options: mergeFormOptions(current.form_options, optionsByLabel(state.snapshot)),
  });
}

function mergeFormOptions(existing = {}, next = {}) {
  const merged = { ...existing };
  for (const [label, options] of Object.entries(next || {})) {
    merged[label] = uniqueOptions(merged[label], options);
  }
  return merged;
}

function liveKeyFor(thread, applicant) {
  return `${slugCompany(thread.company_name)}:${thread.job_id || 'url'}:${applicant.id}`;
}

function releaseJobBrowsers(thread) {
  if (!thread) return;
  const latest = workflowModel.getThread(thread.thread_id) || thread;
  if (latest.status !== 'applied' && latest.current_step !== 'done') return;
  const meta = readJobMeta(latest);
  const keys = new Set([latest.thread_id, meta.live_key].filter(Boolean));
  for (const row of meta.replay_results || []) {
    if (row.profile_id) keys.add(liveKeyFor(latest, { id: row.profile_id }));
  }
  for (const key of keys) {
    closeLiveSession(key);
    closeHeadedSession({ session: key });
  }
  const store = jobStore(latest.company_name, latest.job_url);
  writeJson(store.metaPath, { ...readJobMeta(latest), headed_cdp: '', live_key: '' });
}

function persistHeadedCdp(thread, cdp, liveKey) {
  if (!thread || !cdp) return;
  const store = jobStore(thread.company_name, thread.job_url);
  writeJson(store.metaPath, { ...readJson(store.metaPath, {}), headed_cdp: cdp, live_key: liveKey });
}

function defaultHitlWatch(thread, resume) {
  const meta = readJobMeta(thread);
  const paused = (meta.replay_results || []).find((row) => row.status === 'paused');
  if (paused) {
    return liveWatchState(liveKeyFor(thread, { id: paused.profile_id }))
      || { url: thread.job_url || meta.job_url || '', snapshot: '' };
  }
  return liveWatchState(thread.thread_id) || defaultPageState(thread.thread_id, resume, 0, thread.job_url);
}

function isWatchedConfirmation(watched) {
  if (!watched) return false;
  return isConfirmation({
    url: watched.url || '',
    title: watched.title || '',
    body: `${watched.body || ''} ${watched.snapshot || ''}`,
  });
}

function headedPageUrl(page, fallback = '') {
  try {
    return page?.url?.() || fallback || '';
  } catch {
    return fallback || '';
  }
}

async function finishIfHeadedSubmitted(thread, page, live) {
  if (!thread) return null;
  const url = headedPageUrl(page, live?.url);
  const watched = { url, title: live?.title || '', snapshot: live?.snapshot || '' };
  if (!isWatchedConfirmation(watched)) return null;
  const finished = finishHitlAsApplied(thread, watched);
  return { ...finished, url };
}

async function resolveHitlWatch(thread, pageState) {
  if (pageState) return pageState();
  const watched = defaultHitlWatch(thread, '');
  if (isWatchedConfirmation(watched)) return watched;
  const meta = readJobMeta(thread);
  const paused = (meta.replay_results || []).find((row) => row.status === 'paused');
  if (!paused || !meta.headed_cdp || process.env.NODE_TEST_CONTEXT) return watched;
  try {
    const session = await connectHeadedBrowser(meta.headed_cdp, { allowConfirmation: true });
    if (!watchablePage(session?.page)) return watched;
    rememberLiveSession(liveKeyFor(thread, { id: paused.profile_id }), session);
    const url = headedPageUrl(session.page);
    const title = await Promise.resolve(session.page.title?.()).catch(() => '');
    return { url, title: title || '', snapshot: '' };
  } catch {
    return watched;
  }
}

const hitlWatchRefresh = new Set();

function refreshHitlWatch(thread) {
  if (!thread || process.env.NODE_TEST_CONTEXT) return;
  const meta = readJobMeta(thread);
  const paused = (meta.replay_results || []).find((row) => row.status === 'paused');
  if (!paused || !meta.headed_cdp) return;
  const key = liveKeyFor(thread, { id: paused.profile_id });
  if (liveWatchState(key) || hitlWatchRefresh.has(key)) return;
  hitlWatchRefresh.add(key);
  connectHeadedBrowser(meta.headed_cdp, { allowConfirmation: true })
    .then((session) => {
      if (watchablePage(session?.page)) rememberLiveSession(key, session);
    })
    .catch(() => {})
    .finally(() => hitlWatchRefresh.delete(key));
}

function finishHitlAsApplied(thread, watched) {
  const meta = readJobMeta(thread);
  const paused = (meta.replay_results || []).find((row) => row.status === 'paused');
  const applicant = paused
    ? profileModel.getProfileById(paused.profile_id)
    : profileFromThread(thread);
  persistFormAnswers(thread, applicant, valuesFromWatch(watched), 'human');
  if (paused) {
    const results = (meta.replay_results || []).map((row) => (
      Number(row.profile_id) === Number(paused.profile_id)
        ? {
            email: row.email,
            profile_id: row.profile_id,
            status: 'applied',
            playbook: row.playbook,
            thread_id: row.thread_id,
            error: '',
            confirmed_url: watched?.url || '',
          }
        : row
    ));
    const applicant = profileModel.getProfileById(paused.profile_id);
    if (applicant?.email) {
      jobModel.setJobStatusByUrl(applicant.email, thread.job_url, 'applied');
    }
    return finishReplay(thread, meta, results);
  }
  const teacher = profileFromThread(thread);
  if (teacher?.email) {
    jobModel.setJobStatusByUrl(teacher.email, thread.job_url, 'applied');
  }
  const store = jobStore(thread.company_name, thread.job_url);
  writeJson(store.metaPath, { ...meta, teacher_hitl: false, teacher_confirmed: true });
  workflowModel.upsertThread({
    ...threadFields(thread),
    playbookText: thread.playbook_text,
    playbookPath: thread.playbook_path,
    status: 'applied',
    errorText: '',
    currentStep: 'done',
  });
  const latest = workflowModel.getThread(thread.thread_id);
  releaseJobBrowsers(latest);
  return {
    results: meta.replay_results || [],
    latest,
    hitl: null,
    nodes: nodeStates(latest),
  };
}

function usableWatchSnapshot(watched) {
  const url = String(watched?.url || '');
  const tree = String(watched?.snapshot || '');
  if (!tree || /about:blank/i.test(url)) return '';
  if (extractQuestions(tree).length) return tree;
  return '';
}

function captureHitlFromWatch(thread, watched) {
  const tree = usableWatchSnapshot(watched);
  if (!tree) return;
  const values = valuesByLabel(tree);
  const store = jobStore(thread.company_name, thread.job_url);
  let meta = readJson(store.metaPath, {});
  const paused = (meta.replay_results || []).find((row) => row.status === 'paused');
  if (paused) {
    persistFormAnswers(thread, profileModel.getProfileById(paused.profile_id), values, 'human');
    meta = readJson(store.metaPath, {});
    const error = paused.error || paused.questions?.[0]?.error || '';
    const base = paused.questions?.some((row) => row.key === 'hitl.fix') && /Could not select/i.test(error)
      ? hitlFromReplayError(error, meta)
      : cleanHitlQuestions(paused.questions);
    const questions = applyCapturedValues(base, values, meta);
    writeJson(store.metaPath, {
      ...meta,
      form_snapshot: tree,
      form_url: watched.url || meta.form_url || thread.job_url || '',
      form_options: mergeFormOptions(meta.form_options, optionsByLabel(tree)),
      replay_results: (meta.replay_results || []).map((row) => (
        row.status === 'paused' ? { ...row, questions } : row
      )),
    });
    return;
  }
  if (thread.current_step !== 'hitl') return;
  persistFormAnswers(thread, profileFromThread(thread), values, 'human');
  const questions = applyCapturedValues(teacherHitlQuestions(thread.questions), values, meta);
  workflowModel.updateThreadQuestions(thread.thread_id, questions, 'hitl');
}

function applyCapturedValues(questions, values, meta) {
  return (questions || []).map((row) => {
    const captured = valueForQuestion(values, row.label);
    return {
      ...row,
      value: captured || row.value || '',
      captured: Boolean(captured),
      options: uniqueOptions(row.options, optionsForLabel(meta, row.label)),
    };
  });
}

function valueForQuestion(values, label) {
  const want = String(label || '').replace(/\*+$/g, '').trim().toLowerCase();
  const match = Object.entries(values || {}).find(([key]) => (
    String(key).replace(/\*+$/g, '').trim().toLowerCase() === want
  ));
  return match?.[1] || '';
}

function savedAnswersFor(meta, profileId) {
  const bucket = meta?.saved_answers || {};
  return {
    ...applicationAnswerModel.answersFor(profileId),
    ...(bucket[String(profileId)] || bucket[profileId] || {}),
  };
}

function valuesFromWatch(watched) {
  const live = String(watched?.form_snapshot || '').trim();
  if (live && extractQuestions(live).length) return valuesByLabel(live);
  const current = String(watched?.snapshot || '').trim();
  if (current && extractQuestions(current).length) return valuesByLabel(current);
  return {};
}

function persistFormAnswers(thread, applicant, values, source = 'profile') {
  if (!thread || !applicant?.id || !values || !Object.keys(values).length) return;
  persistCapturedAnswers(applicant, Object.entries(values).map(([label, value]) => ({
    label,
    field: fieldForLabel(label) || 'hitl',
    value,
  })));
  applicationAnswerModel.upsertAnswers(
    applicant.id,
    Object.entries(values).map(([label, value]) => ({ label, value, source })),
    source,
  );
  const store = jobStore(thread.company_name, thread.job_url);
  const meta = readJson(store.metaPath, {});
  const id = String(applicant.id);
  const current = { ...savedAnswersFor(meta, id) };
  for (const [label, value] of Object.entries(values)) {
    const text = String(value || '').trim();
    if (!text || text.length > 160) continue;
    if (/location|city/i.test(label) && !looksLikeLocation(text)) continue;
    current[label] = text;
    const field = fieldForLabel(label);
    if (field && field !== 'hitl') {
      current[field] = text;
      current[`profile.${field}`] = text;
    }
  }
  writeJson(store.metaPath, {
    ...meta,
    saved_answers: { ...meta.saved_answers, [id]: current },
  });
}

function persistCapturedAnswers(applicant, questions) {
  if (!applicant?.email) return;
  const current = profileModel.getProfileById(applicant.id) || profileService.getProfile(applicant.email) || {};
  const updates = {};
  for (const row of questions || []) {
    const field = row.field && row.field !== 'hitl' ? row.field : fieldForLabel(row.label);
    const value = String(row.value || '').trim();
    if (!field || field === 'hitl' || !value) continue;
    if (field === 'location' && !looksLikeLocation(value)) continue;
    if (field === 'location' && looksLikeLocation(current.location) && value.length < String(current.location).length) continue;
    if (field === 'needs_sponsorship') {
      updates[field] = /^(yes|true)$/i.test(value);
      continue;
    }
    updates[field] = value;
  }
  if (!Object.keys(updates).length) return;
  profileService.saveProfile(applicant.email, { ...current, ...updates });
}

function formSnapshotFor(state, meta = {}) {
  const current = state?.snapshot || '';
  if (current && !isConfirmation(state) && extractQuestions(current).length) return current;
  if (meta.form_snapshot) return meta.form_snapshot;
  return current;
}

function boundPlaybookPath(thread, profileId) {
  const store = jobStore(thread.company_name, thread.job_url);
  return path.join(store.dir, 'profiles', String(profileId), 'playbook.md');
}

function profileFromThread(thread) {
  return profileModel.getProfileById(thread.profile_id) || {};
}

function threadFields(thread) {
  return {
    threadId: thread.thread_id,
    companyName: thread.company_name,
    jobId: thread.job_id,
    profileId: thread.profile_id,
    mode: thread.mode,
    status: thread.status,
    errorText: thread.error_text,
    screenshotPath: thread.screenshot_path,
    playbookPath: thread.playbook_path,
    playbookText: thread.playbook_text,
    familyLabel: thread.family_label,
    jobTitle: thread.job_title,
    jobUrl: thread.job_url,
    currentStep: thread.current_step,
  };
}

function normalizeLabel(value) {
  return String(value || '').toLowerCase().replace(/[*:\s]+/g, ' ').trim();
}

function titleCase(value) {
  return String(value || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim();
}

function slugCompany(name) {
  return String(name || 'company').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'company';
}
