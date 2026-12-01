import { parseTabList } from './playwrightCli.js';
import { verifyCustomerSignin } from './chromeSigninService.js';
export function openStageOneJobTab({ open, run, session, flags, jobUrl, reuseSession = false }) {
  const sessionArg = `-s=${session}`;
  if (reuseSession) {
    const opened = run([sessionArg, 'tab-new', 'about:blank']);
    if (opened.status !== 0 || /### Error/.test(opened.stdout)) throw new Error('Could not open a new application tab.');
  } else {
    open('about:blank', { session, ...flags });
  }
  const listed = run([sessionArg, 'tab-list']);
  const tab = parseTabList(listed.stdout).find((candidate) => candidate.selected && candidate.url === 'about:blank');
  if (listed.status !== 0 || !tab) throw new Error('Could not confirm the new application tab opened.');
  const navigation = run([sessionArg, 'run-code', `async page => {
    if (page.url() !== 'about:blank') throw new Error('The new application tab changed');
    const job = new URL(${JSON.stringify(jobUrl)});
    await page.goto(job.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const actual = new URL(page.url());
    const path = url => url.pathname.replace(/^\\/[a-z]{2}-[a-z]{2}(?=\\/)/i, '').replace(/\\/$/, '');
    if (actual.origin !== job.origin || path(actual) !== path(job)) throw new Error('The employer redirected to a different job page');
    return true;
  }`], { timeoutMs: 35000 });
  if (navigation.status !== 0 || !/### Result\s*\ntrue\s*(?:\n###|$)/.test(navigation.stdout)) {
    throw new Error('Could not confirm the selected job loaded in the new tab.');
  }
  return tab.index;
}

export function openStageOneJob({ open, run, session, flags, jobUrl, email, reuseSession = false }) {
  const tabIndex = openStageOneJobTab({ open, run, session, flags, jobUrl, reuseSession });
  let signinError;
  try {
    const check = run([`-s=${session}`, 'tab-new', 'about:blank']);
    if (check.status !== 0 || /### Error/.test(check.stdout)) throw new Error('Could not open the Google sign-in check tab.');
    verifyCustomerSignin(run, session, email);
  }
  catch (error) { signinError = error; }
  finally {
    const restored = run([`-s=${session}`, 'tab-select', String(tabIndex)]);
    if (restored.status !== 0 || /### Error/.test(restored.stdout)) throw new Error('Could not restore the selected job tab after the Google sign-in check.');
  }
  return { tabIndex, signinError };
}
