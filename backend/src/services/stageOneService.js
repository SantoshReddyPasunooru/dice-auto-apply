import { isWorkdayJob } from './atsRouting.js';
import {claimChangedPageRecovery} from './applicationRecoveryBudget.js';
import {applicationProfileRevision} from './applicationProfileRevision.js';
import {answersFor} from '../models/applicationAnswerModel.js';
import {scheduleApplicationWorker} from './applicationWorkerQueue.js';
import {pageIssues} from './applicationPageIssues.js';
import {setPendingQuestions} from './workflowQuestions.js';
import { registerApplicationWorker, terminateInterruptedWorkers } from './applicationWorkerRegistry.js';
import { monitorStatus, WORKDAY_SECURITY_PAUSE } from './stageOneMonitor.js';
import { recordRunStep } from './applicationRunContext.js';
import { requireCompleteProfile, strictProfileReadiness } from './strictProfileReadiness.js';
import { monitorRecoveryDecision } from './monitorRecoveryPolicy.js';
import { getEmployerAccount, reserveAccountCreationRecovery } from './employerAccountState.js';
import { getDb } from '../db/database.js';
import { getCredential } from '../models/customerCredentialModel.js';
import { fork } from 'node:child_process';
import { listCustomers } from './profileService.js';
import { profileFlags } from './chromeProfileService.js';
import { getApplicationPassword, applicationPasswordRevision } from './applicationPasswordService.js';
import { getJobLink } from '../models/jobLinkModel.js';
import * as runs from '../models/applyRunModel.js';
import { liveReusableRunForEmail, isCustomerBrowserOpen } from './browserSessionLiveness.js';
export const stageWorkers = new Map();
export const stageMonitorWorkers = new Map();
export function ensureStageMonitor(id) {
  if (stageMonitorWorkers.has(id)) return;
  getDb().exec('CREATE TABLE IF NOT EXISTS stage_one_password_revisions(run_id INTEGER PRIMARY KEY,revision TEXT); CREATE TABLE IF NOT EXISTS stage_one_recoveries(run_id INTEGER,revision TEXT,step TEXT,PRIMARY KEY(run_id,revision,step))');
  const child = fork(new URL('./stageOneMonitorWorker.js', import.meta.url), [], { execArgv: [], detached: true, stdio: ['ignore','inherit','inherit','ipc'], env: { ...process.env, APPLY_RUN_WORKER: '1' } });
  stageMonitorWorkers.set(id, child);
  registerApplicationWorker(id,'monitor',child);
  child.once('exit', () => stageMonitorWorkers.delete(id));
  child.once('error', () => stageMonitorWorkers.delete(id));
  child.on('message', ({ observation }) => {
    try {
      let run = runs.getRunById(id);
      if (!run || run.status === 'stopped') return;
      if(observation.step==='job_unavailable') {runs.updateRun(id,{status:'needs_input',error:'The selected job page does not exist or is no longer available. Select another job. Saved customer data and employer account are preserved.'});return;}
      if (observation.step === 'security_check') {
        if (!stageWorkers.has(id) && ['awaiting_auth', 'needs_input'].includes(run.status) && run.error !== WORKDAY_SECURITY_PAUSE) {
          runs.updateRun(id, { status: 'needs_input', error: WORKDAY_SECURITY_PAUSE });
        }
        return;
      }
      if (run.status === 'needs_input' && run.error === WORKDAY_SECURITY_PAUSE) {
        const capture = monitorStatus(id);
        const hasRoute = capture?.actions?.some(action => ['apply_manually','open_application','email','google'].includes(action));
        if (!capture?.capture_ok || (observation.step !== 'application' && !hasRoute) ||
            runs.hasBusyRunForEmail(run.email, { exceptId: id })) return;
        runs.updateRun(id, { status: 'awaiting_auth', error: 'Workday has reopened the employer page. Checking how to continue.' });
        run = runs.getRunById(id);
      }
      if (observation.step === 'application' && !stageWorkers.has(id) && run.status !== 'continuing') {
        if(run.status==='needs_input' && pageIssues(id).changed){
          const key=getDb().prepare('SELECT page_key FROM application_page_observations WHERE run_id=?').get(id)?.page_key||'';
          const person=listCustomers().find(person=>person.email===run.email);
          if(!claimChangedPageRecovery(id,key,applicationProfileRevision(person,answersFor(person?.id)))){if(!run.error?.startsWith('Automatic recovery stopped'))runs.updateRun(id,{status:'needs_input',error:'Automatic recovery stopped after repeated attempts on the same questionnaire. Saved answers are preserved. Complete only the listed missing declarations or resolve the specific unsupported control.'});return;}
          setPendingQuestions(id,[]);runs.updateRun(id,{status:'continuing',error:'Page changed. Automatic filling will resume when this profile is available.'});
          return;
        }
        import('./automaticApplicationService.js').then(module=>module.startAutomaticApplication(id)).catch(error=>console.error('[automatic application]',error.message));
        return;
      }
      if (!stageWorkers.has(id) && run.status === 'awaiting_auth') {
        const capture=monitorStatus(id);
        const action=['apply_manually','open_application','email','google'].find(candidate=>capture?.actions?.includes(candidate));
        if(action && capture.capture_ok) {
          getDb().exec('CREATE TABLE IF NOT EXISTS automatic_handoffs(run_id INTEGER,action TEXT,PRIMARY KEY(run_id,action))');
          if(getDb().prepare('INSERT OR IGNORE INTO automatic_handoffs(run_id,action) VALUES (?,?)').run(id,action).changes) {
            recordRunStep(id,'account_handoff',`Detected ${action}; taking the supported account/application-entry route automatically.`);
            import('./stageOneActions.js').then(module=>module.approveStageOneAction({role:'admin'},id,action,capture.captured_at,true,capture.capture_page_key)).catch(error=>{if(error.status===409 || error.code==='BROWSER_BUSY'){getDb().prepare('DELETE FROM automatic_handoffs WHERE run_id=? AND action=?').run(id,action);return;}if(runs.getRunById(id)?.status!=='stopped')runs.updateRun(id,{status:'needs_input',error:error.message});});
          }
        }
      }
      // Stuck-page recovery is now an explicit admin choice under the screenshot.
      // Monitoring continues; it must not silently execute a proposed recovery.
      if (!stageWorkers.has(id) && run.status === 'error') {
        getDb().prepare('UPDATE stage_one_monitor SET message=message || ? WHERE run_id=? AND message NOT LIKE ?').run(' Choose an action below and click Proceed.', id, '%Choose an action below%');
      }
    } catch (error) { console.error('[monitor recovery]', error.message); }
  });
  child.send({ id });
}
function reject(message, status = 400) { throw Object.assign(new Error(message), { status }); }
export function startStageOne(user, { email, url, id, confirmed = false, refreshSignin = false, verifyFirst = false, signupRecovery = false } = {}, { queuedRunId } = {}) {
  if (user?.role !== 'admin') reject('Only an admin can start employer sign-in.', 403);
  const old = id ? runs.getRunById(Number(id)) : null;
  if (id && (!old || !old.batch_session || !isWorkdayJob(old.job_url))) reject('Stage 1 run not found.');
  const person = listCustomers().find((p) => p.email === (old?.email || email));
  if (!person) reject('Customer not found.');
  requireCompleteProfile(person);
  if (old?.error?.startsWith('The selected job is open. Google sign-in')) reject('Finish Google sign-in in the separate tab, then Stop this task and start it again to verify sign-in.');
  if (old && !['awaiting_auth', 'error'].includes(old.status)) reject('This run is not waiting for sign-in help.');
  const job = getJobLink(old?.job_url || url);
  if (!job) reject('Select a saved job first.');
  const queued = queuedRunId == null ? null : runs.getRunById(queuedRunId);
  if (queuedRunId != null && (old || queued?.status !== 'queued' || queued.email !== person.email || queued.job_url !== job.url)) {
    reject('This Workday queue entry changed before it could start.', 409);
  }
  if (!old) {
    profileFlags(person.chrome_profile, person.email);
    if (!getApplicationPassword(person.email) && !getApplicationPassword(person.email, new URL(job.url).hostname) && !getCredential(person.id, new URL(job.url).hostname)?.password) reject('Save the customer’s application password in Profiles first.');
    if (runs.hasBusyRunForEmail(person.email)) reject('This customer already has a task. Open or stop that task before starting another.');
  }
  // Confirmed live: reusableRunForEmail only checks the DB status of the row it's reusing,
  // never whether that row's own batch_session still has a live playwright-cli daemon
  // behind it -- once that window closed (same class of bug already fixed for the legacy
  // Company Apply flow in applyRunService.js, see liveReusableRunForEmail's own comment),
  // every later Workday job for this customer kept trying to open a new tab in a window
  // that no longer existed, failing every single one with "Could not open a new
  // application tab." in a row. Ask the OS for the real answer here too.
  const existingSession = !old && liveReusableRunForEmail(person.email)?.batch_session;
  // Confirmed live: hasBusyRunForEmail above doesn't count 'error'/'needs_input' as busy
  // (by design -- those are terminal-ish, waiting-on-a-human states), but the Chrome
  // window a job in one of those states opened is deliberately left open for review. A
  // batch of several Workday jobs for the same customer, each correctly started only
  // after the previous one's own start call returned, still collided: by the time job N
  // started, job N-1 was no longer "busy" while its window was still genuinely open, so
  // job N tried to open its OWN fresh window on the same profile and failed with
  // "already open," one after another down the whole batch. Only matters when there's no
  // live session to reuse above -- reusing one means deliberately opening a tab in that
  // same already-open window, which is correct, not a conflict.
  if (!old && !existingSession && isCustomerBrowserOpen(person.email)) {
    throw Object.assign(new Error('This customer Chrome session is already open. Close that customer automation window before retrying.'), { status: 409, code: 'CUSTOMER_CHROME_BUSY' });
  }
  const batchSession = old?.batch_session || existingSession || `stage1-${Date.now()}-${person.id}`;
  const entry = old || queued || runs.insertRun({ job_url: job.url, job_title: job.title, company: job.company, email: person.email, name: person.name, batch_session: batchSession });
  runs.updateRun(entry.id, { status: 'opening', error: null, batch_session: batchSession });
  const run = runs.getRunById(entry.id);
  scheduleApplicationWorker(run.id,()=>{
  const child = fork(new URL('./stageOneWorker.js', import.meta.url), [], { execArgv: [], detached: true, stdio: ['ignore','inherit','inherit','ipc'], env: { ...process.env, APPLY_RUN_WORKER: '1' } });
  stageWorkers.set(run.id, child);
  registerApplicationWorker(run.id,'controller',child);
  ensureStageMonitor(run.id);
  getDb().prepare('INSERT INTO stage_one_password_revisions(run_id,revision) VALUES (?,?) ON CONFLICT(run_id) DO UPDATE SET revision=excluded.revision').run(run.id, applicationPasswordRevision(person.email, new URL(job.url).hostname));
  const fail = () => { if (!['stopped','error'].includes(runs.getRunById(run.id)?.status)) runs.updateRun(run.id, { status: 'error', error: 'Employer sign-in worker stopped unexpectedly. Open Chrome or retry.' }); };
  child.once('error', fail);
  child.once('exit', (code) => { stageWorkers.delete(run.id); if (code) fail(); });
  child.send({ run, person, resume: Boolean(old && old.tab_index!=null), reuseSession: Boolean(existingSession), confirmed: Boolean(old && confirmed), refreshSignin, verifyFirst, signupRecovery });
  return child;
  },{isStopped:()=>runs.getRunById(run.id)?.status==='stopped',onQueued:()=>runs.updateRun(run.id,{status:'opening',error:'Queued for available browser capacity. This task will start automatically.'}),onError:error=>runs.updateRun(run.id,{status:'error',error:error.message})});
  return runs.getRunById(run.id);
}

export function stageOneReadiness(user, email, url) {
  if (user?.role !== 'admin') reject('Admin access required.', 403);
  const person = listCustomers().find((p) => p.email === email);
  if (!person) reject('Customer not found.');
  const scope = new URL(url).hostname;
  let chromeReady = true;
  try { profileFlags(person.chrome_profile, person.email); } catch { chromeReady = false; }
  const account = getEmployerAccount(email, scope);
  const passwordReady = Boolean(getApplicationPassword(email, scope) || getCredential(person.id, scope)?.password || getApplicationPassword(email));
  const running = runs.hasBusyRunForEmail(email);
  const strict = strictProfileReadiness(person);
  return { profileReady:strict.ready, missingProfile:strict.missing, chromeReady, passwordReady, running, accountState: account?.state || 'unknown', nextAction: !strict.ready ? `Complete profile: ${strict.missing.map(item=>item.label).join(', ')}` : !chromeReady ? 'Chrome setup needed' : !passwordReady ? 'Password needed' : running ? 'Another task is running' : account?.state === 'verification_required' ? 'Verify existing employer account' : account ? 'Sign in to existing employer account' : 'Open job and check employer account' };
}
export function reconcileInterruptedStageRuns() {
  terminateInterruptedWorkers();
  const database=getDb();
  database.prepare("UPDATE apply_runs SET status='awaiting_auth', error='Backend restarted. Inspecting the live browser before continuing; saved accounts and verified progress are preserved.' WHERE batch_session LIKE 'stage1-%' AND status IN ('opening','filling','logging_in','awaiting_auth')").run();
  // Monitoring re-observes; it never replays prior clicks or account creation.
  for(const run of database.prepare("SELECT id,status,tab_index FROM apply_runs WHERE batch_session LIKE 'stage1-%' AND status IN ('awaiting_auth','needs_input','waiting')").all()){
    if(run.status==='awaiting_auth' && run.tab_index==null){try{startStageOne({role:'admin'},{id:run.id});}catch(error){runs.updateRun(run.id,{status:'needs_input',error:error.message});}}
    else ensureStageMonitor(run.id);
  }
}
