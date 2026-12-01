import { rememberApplicationProofTab } from './applicationSubmissionProof.js';
import {enterApplicationTrace} from './applicationPerformance.js';
import {signedInApplicationEntry} from './signedInApplicationEntry.js';
import {settleAuthenticationDecisions,recoverInterruptedAgentDecisions} from './applicationDecisionStore.js';
import {decideAuthenticationStep} from './applicationAuthenticationDecisions.js';
import { getDb } from '../db/database.js';
import { requireCompleteProfile } from './strictProfileReadiness.js';
import { accountWasAttempted, reserveAccountCreation, markEmployerAccount, getEmployerAccount, reserveVerificationResend } from './employerAccountState.js';
import { verifyEmployerEmail } from './gmailEmployerVerification.js';
import { employerSigninLoop } from './employerSigninLoop.js';
import { openHeaded } from './playwrightCli.js';
import { runCli } from './playbookFill.js';
import { profileFlags, prepareCustomerChrome } from './chromeProfileService.js';
import { getApplicationPassword, saveApplicationPassword } from './applicationPasswordService.js';
import { openStageOneJob } from './stageOneBrowser.js';
import * as runs from '../models/applyRunModel.js';
import { getCredential } from '../models/customerCredentialModel.js';
process.once('message', async ({ run, person, resume, reuseSession, confirmed, refreshSignin, verifyFirst, signupRecovery }) => {
  enterApplicationTrace(run.id);
  const session = run.batch_session;
  try {
    requireCompleteProfile(person);
    if (!resume) {
      const flags = prepareCustomerChrome(profileFlags(person.chrome_profile, person.email), person.email);
      const opened = openStageOneJob({ open: openHeaded, run: runCli, session, flags, jobUrl: run.job_url, email: person.email, reuseSession });
      runs.updateRun(run.id, { tab_index: opened.tabIndex });
      rememberApplicationProofTab(run, opened.tabIndex, runCli);
      if (opened.signinError) {
        runs.updateRun(run.id, { status: 'awaiting_auth', error: 'The selected job is open. Google sign-in needs attention in the separate Google tab. Complete sign-in there, then close this automation window and start again. Employer credentials have not been entered.' });
        return;
      }
    }
    if (resume) runCli([`-s=${session}`, 'tab-select', String(run.tab_index ?? 0)]);
    if (resume && refreshSignin) {
      const navigation = runCli([`-s=${session}`, 'goto', run.job_url]);
      if (navigation.status !== 0) throw new Error('Could not reopen the job for updated employer credentials.');
    }
    const scope = new URL(run.job_url).hostname;
    const existing = getCredential(person.id, scope);
    const password = getApplicationPassword(person.email, scope) || existing?.password || getApplicationPassword(person.email);
    if (!password) throw new Error('Save the customer’s application password in Profiles first.');
    // Browser code returns only status and email; never emit form values or credentials.
    recoverInterruptedAgentDecisions(run.id);
    let observeOnly = !refreshSignin && Boolean(getDb().prepare("SELECT 1 FROM application_agent_decisions WHERE run_id=? AND phase='authentication' AND action='authenticate' AND state IN ('awaiting_result','interrupted') LIMIT 1").get(run.id));
    let activationComplete = false;
    let signupAuthorized = false;
    const previousAccount = getEmployerAccount(person.email, scope);
    const startedAt = previousAccount?.updated_at ? new Date(previousAccount.updated_at.replace(' ', 'T') + 'Z').getTime() - 60000 : Date.now() - 60000;
    const buildCode = (preferredAction) => `async page => (${employerSigninLoop.toString()})(page, ${JSON.stringify({ email: person.email, password, singleStep:true,preferredAction,hasEmployerAccount: !signupRecovery && Boolean(existing || getApplicationPassword(person.email, scope) || accountWasAttempted(person.email, scope)), allowSignup: Boolean(signupRecovery) || (!resume && !activationComplete && !accountWasAttempted(person.email, scope)), observeOnly, signupAuthorized, signupSubmitted: signupAuthorized && observeOnly })})`;

    if (confirmed) {
      const check = runCli([`-s=${session}`, 'run-code', `async page => {
        if (await page.locator('input[type="password"]:visible').count()) return { ready: false };
        const body = (await page.locator('body').innerText()).toLowerCase();
        return { ready: !/verify your email|check your email(?! for updates)|verification code|access denied|captcha/.test(body) };
      }`]);
      let verified;
      try { verified = JSON.parse(check.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1]); } catch { /* fail closed */ }
      if (check.status !== 0 || !verified?.ready) throw new Error('Finish sign-in and website verification in Chrome before confirming the account.');
      // Explicit admin attestation is kept distinct from automatic identity verification.
      runs.updateRun(run.id, { status: 'waiting', error: 'Stage 1 complete — employer account identity confirmed by admin. No application answers filled.' });
    } else {
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
      const execute=async code=>{if(runs.getRunById(run.id)?.status==='stopped')throw new Error('Task stopped');const response=runCli([`-s=${session}`,'run-code',code]);return JSON.parse(response.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1] || 'null');};
      let result=verifyFirst?{state:'needs_email',message:'Checking pending employer verification'}:await decideAuthenticationStep({run:runs.getRunById(run.id),execute,observeOnly,act:(action,guardedExecute)=>(guardedExecute||execute)(buildCode(action))});
      if(!result?.state)throw new Error('Employer account response could not be checked.');
      if (result.state === 'signup_fallback') {
        if (!signupRecovery && accountWasAttempted(person.email, scope)) throw new Error('Employer sign-in rejected. Account creation was already attempted; duplicate sign-up is blocked.');
        const navigation = runCli([`-s=${session}`, 'run-code', `async page => {
          const create = page.getByRole('link', { name: /^create account$|^sign up$/i }).or(page.getByRole('button', { name: /^create account$|^sign up$/i })).filter({ visible: true });
          if (await create.count() !== 1) return { opened: false };
          await create.click({ timeout: 3000 });
          return { opened: true };
        }`]);
        let opened;
        try { opened = JSON.parse(navigation.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1]); } catch { /* fail closed */ }
        if (!opened?.opened) throw new Error('Sign-in rejected and a unique Create Account action could not be found. Review Chrome.');
        observeOnly = false;
        continue;
      }
      if (result.state === 'account_exists') {
        markEmployerAccount(person.email, scope, 'existing');
        saveApplicationPassword(person.email, password, scope);
        signupAuthorized = false;
        activationComplete = true;
        observeOnly = false;
        runCli([`-s=${session}`, 'run-code', `async page => {
          const login = page.getByRole('link', { name: /^sign in$/i }).filter({ visible: true });
          if (await login.count() === 1) await login.click({ timeout: 3000 });
        }`]);
        continue;
      }
      if (result.state === 'ready_signup') {
        saveApplicationPassword(person.email, password, scope);
        if (!reserveAccountCreation(person.email, scope) && !signupRecovery) throw new Error('Account creation was already attempted for this customer and employer. Use the saved credentials to sign in; duplicate sign-up is blocked.');
        signupAuthorized = true;
        signupRecovery = false;
        continue;
      }
      if (result.state === 'account_created') {
        signupAuthorized = false;
        observeOnly = false;
        activationComplete = true;
        continue;
      }
      if (result.state === 'needs_email') {
        markEmployerAccount(person.email, scope, 'verification_required');
        saveApplicationPassword(person.email, password, scope);
        runs.updateRun(run.id, { status: 'awaiting_auth', error: 'Checking Gmail in the same customer Chrome profile for employer verification.' });
        const verification = runCli([`-s=${session}`, 'run-code', `async page => (${verifyEmployerEmail.toString()})(page, ${JSON.stringify({ email: person.email, jobUrl: run.job_url, startedAt })})`], { timeoutMs: 45000 });
        let outcome;
        try { outcome = JSON.parse(verification.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1]); } catch { /* fail closed */ }
        if (outcome?.missing && reserveVerificationResend(person.email, scope)) {
          runCli([`-s=${session}`, 'run-code', `async page => {
            const resend = page.getByRole('link', { name: /^resend account verification$/i }).or(page.getByRole('button', { name: /^resend account verification$/i })).filter({ visible: true });
            if (await resend.count() === 1) await resend.click({ timeout: 3000 });
          }`]);
        }
        if (outcome?.verified && !activationComplete) {
          markEmployerAccount(person.email, scope, 'verified');
          activationComplete = true;
          verifyFirst = false;
          observeOnly = false; // One sign-in attempt is allowed after successful activation.
          saveApplicationPassword(person.email, password, scope);
        }
        result = { state: 'awaiting_auth', message: outcome?.message || 'Could not check Gmail. Review the separate Gmail tab.', attempted: observeOnly };
      }
      if(result.state==='waiting')settleAuthenticationDecisions(run.id,true,'Employer account identity independently verified.');
      if(/rejected|locked/i.test(result.message||''))settleAuthenticationDecisions(run.id,false,'Employer credentials were rejected; no blind retry.');
      if (result.state === 'waiting') {
        runs.updateRun(run.id, { status: 'opening', error: 'Returning to the selected job after verifying employer sign-in.' });
        const returned = runCli([`-s=${session}`, 'run-code', `async page=>(${signedInApplicationEntry.toString()})(page,${JSON.stringify(run.job_url)},${JSON.stringify(person.email)})`]);
        let final;
        try { final = JSON.parse(returned.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1]); } catch { /* fail closed */ }
        if (!final?.ready) throw new Error(final?.reason || 'Could not confirm the selected job after sign-in.');
        result.message = 'Stage 1 complete — signed in as the customer at the selected job. No application fields filled.';
      }
      if (/^Another account agreement needs review/.test(result.message)) {
        runs.updateRun(run.id, { status: 'needs_input', error: result.message });
        return;
      }
      runs.updateRun(run.id, { status: result.state === 'waiting' ? 'awaiting_auth' : result.state, error: result.state === 'waiting' ? 'Customer signed in. Continuing to Apply Manually and application filling.' : result.message });
      if (/Opened Google sign-in/.test(result.message)) {
        getDb().exec('CREATE TABLE IF NOT EXISTS stage_one_approved_actions(id INTEGER PRIMARY KEY,run_id INTEGER,action TEXT,approved_at TEXT DEFAULT CURRENT_TIMESTAMP)');
        getDb().prepare('INSERT INTO stage_one_approved_actions(run_id,action) VALUES (?,?)').run(run.id,'google');
      }
      if (result.state === 'waiting') markEmployerAccount(person.email, scope, 'signed_in');
      if (result.state === 'waiting' && result.signup) saveApplicationPassword(person.email, password, scope);
      observeOnly = observeOnly || result.attempted;
      if (/rejected|locked|No automatic retry/i.test(result.message)) {
        runs.updateRun(run.id, { status: 'error', error: result.message });
        break;
      }
      if (['waiting', 'error'].includes(result.state)) return;
      if (result.state === 'awaiting_auth' && /unavailable|Google|security|captcha|manually|verification/i.test(result.message)) return;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      }
      const lastResult = runs.getRunById(run.id);
      if (lastResult?.status === 'awaiting_auth') runs.updateRun(run.id, { status: 'error', error: `Sign-in monitoring ended: ${lastResult.error || 'The account identity could not be verified.'} Stop this task before starting a new attempt.` });
    }
    if (confirmed) saveApplicationPassword(person.email, password, scope);
  } catch (error) {
    if(runs.getRunById(run.id)?.status==='stopped')return;
    runs.updateRun(run.id, { status: 'error', error: error.message });
  } finally { process.disconnect(); }
});
