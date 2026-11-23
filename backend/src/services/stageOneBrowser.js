import { parseTabList } from './playwrightCli.js';
import { verifyCustomerSignin } from './chromeSigninService.js';
export function openStageOneJob({ open, run, session, flags, jobUrl, email, reuseSession = false }) {
  if (reuseSession) {
    const opened = run([`-s=${session}`, 'tab-new', jobUrl]);
    if (opened.status !== 0 || /### Error/.test(opened.stdout)) throw new Error('Could not open a new application tab.');
  } else {
    open(jobUrl, { session, ...flags });
  }
  const tabs = parseTabList(run([`-s=${session}`, 'tab-list']).stdout);
  const jobTab = tabs.find((tab) => tab.selected) || tabs.find((tab) => tab.url === jobUrl);
  if (!jobTab) throw new Error('Could not confirm the job tab opened.');
  const check = run([`-s=${session}`, 'tab-new', 'https://myaccount.google.com/']);
  if (check.status !== 0) throw new Error('The job is open, but Google sign-in could not be checked.');
  let signinError;
  try { verifyCustomerSignin(run, session, email); }
  catch (error) { signinError = error; }
  finally { run([`-s=${session}`, 'tab-select', String(jobTab.index)]); }
  return { tabIndex: jobTab.index, signinError };
}
