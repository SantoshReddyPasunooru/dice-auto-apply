import { execFileSync } from 'node:child_process';
import * as applyRunModel from '../models/applyRunModel.js';
import { listCustomers } from './profileService.js';
import { customerSetupFlags } from './chromeProfileService.js';

// Confirmed live (legacy Company Apply flow, then again on Workday Stage 1 -- same bug,
// two separate call sites that each made this same DB-only decision independently):
// reusableRunForEmail only checks the DB status of the row it's reusing ('waiting'/
// 'needs_input'/'paused'), never whether that row's own batch_session still has a live
// playwright-cli daemon behind it -- so once that browser window closes (a human quitting
// it, Chrome crashing, the daemon simply dying) while the row is still sitting in one of
// those statuses, every subsequent job for this email kept trying to open a new tab in a
// window that no longer exists, failing every single one with "Could not open a new
// application tab." in a row. Ask the OS for the real answer instead of trusting DB
// bookkeeping -- if the reusable row's own daemon isn't actually running, this isn't a
// session to reuse at all, so the caller should fall through exactly like a first launch
// and open a fresh Chrome instead of repeating a guaranteed failure.
export function liveReusableRunForEmail(email) {
  const reusable = applyRunModel.reusableRunForEmail(email);
  if (!reusable) return null;
  try {
    return execFileSync('pgrep', ['-f', `cliDaemon.js ${reusable.batch_session} `], { encoding: 'utf8' }).trim().length > 0
      ? reusable
      : null;
  } catch {
    return null;
  }
}

// Confirmed live (Workday Stage 1): startStageOne only ever checked hasBusyRunForEmail
// (a DB status query) before opening a brand-new Chrome window for a fresh start -- but a
// job that reached 'error' or 'needs_input' doesn't count as "busy" there by design (those
// are terminal-ish, waiting-on-a-human states, not active work), even though the browser
// window that job opened is deliberately left open for the human to review. A batch of
// several Workday jobs for the same customer, each correctly started only after the
// previous one's own start call returned, still collided: by the time job N started, job
// N-1 had already reached 'error'/'needs_input' (no longer "busy") while its Chrome window
// was still genuinely open, so job N tried to open its OWN fresh window on the same
// profile and failed with "This customer Chrome session is already open," one after
// another down the whole batch -- the exact same class of gap already fixed for the legacy
// Company Apply flow's own profileBrowserInUse check (see applyRunService.js), just never
// extended to this second, independent caller. Ask the OS directly instead.
export function isCustomerBrowserOpen(email) {
  const person = listCustomers().find((row) => row.email === email);
  if (!person?.chrome_profile) return false;
  try {
    const flags = customerSetupFlags(email);
    return execFileSync('pgrep', ['-f', flags.userDataDir], { encoding: 'utf8' }).trim().length > 0;
  } catch {
    return false;
  }
}
