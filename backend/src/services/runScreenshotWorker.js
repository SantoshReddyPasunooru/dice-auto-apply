import { captureRunScreenshot } from './runScreenshotMonitor.js';
import { runCli } from './playbookFill.js';
import { getRunById } from '../models/applyRunModel.js';
import { checkNeedsInputProgress } from './applyRunService.js';
let stopping = false;
process.on('disconnect', () => { stopping = true; process.exit(0); });
process.on('SIGTERM', () => { stopping = true; process.exit(0); });
process.on('error', () => { stopping = true; });
process.once('message', async ({ id }) => {
  while (!stopping) {
    const started = Date.now();
    const run = getRunById(id);
    if (!run || ['stopped', 'submitted'].includes(run.status)) break;
    let capture;
    try { capture = await captureRunScreenshot(run, (args) => runCli(args, { observation: true })); }
    catch { /* next capture retries; this never touches fill state */ }
    // Paused runs aren't watched by anything else once their own fill worker has already
    // exited -- piggyback on this same periodic tick (already forked, already polling
    // this one run) to notice if the admin finished it by hand or moved it to a new page.
    // 'error' is included: a failed fill (e.g. "could not verify the application form")
    // often just means the page hadn't finished loading yet, and the tab is still live.
    if (['needs_input', 'error'].includes(run.status) && !capture?.confirmed) {
      try { checkNeedsInputProgress(run); } catch (error) { console.error('[needs-input-check]', id, error.message); }
    }
    await new Promise((resolve) => setTimeout(resolve, Math.max(100, 10000 - (Date.now() - started))));
  }
  process.disconnect();
});
