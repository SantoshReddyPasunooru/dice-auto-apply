import { getRunById, updateRun } from './models/applyRunModel.js';
import { reconcileInterruptedStageRuns, stageWorkers, stageMonitorWorkers } from './services/stageOneService.js';
import { sweepContinuingRuns, sweepQueuedRuns, sweepQueuedResumePrep } from './services/applyRunService.js';
import { reconcileScreenshotMonitors } from './services/runScreenshotMonitor.js';
import { createApp } from './app.js';
import { config } from './config/index.js';
import { initDatabase } from './db/database.js';
import { ensureAdminAccount } from './services/authService.js';
import * as gmailInboxScheduler from './services/gmailInboxScheduler.js';

initDatabase();
ensureAdminAccount();
reconcileInterruptedStageRuns();
reconcileScreenshotMonitors();
const app = createApp();

app.listen(config.port, (error) => {
  if (error) {
    console.error(`Failed to start API on port ${config.port}: ${error.message}`);
    process.exit(1);
  }
  console.log(`API http://localhost:${config.port}`);
  console.log(`Data ${config.dataDir}`);
  console.log(`Database ${config.dbPath}`);
  gmailInboxScheduler.start();
  console.log(`Gmail auto-sync every ${Math.round(config.gmailAutoSyncIntervalMs / 60000)} minute(s)`);
  // Safety net for the per-customer apply queue: promotes a customer's next queued job the
  // moment their current one is free, even for flows (like Workday) with no exit event to hook.
  setInterval(() => { try { sweepQueuedRuns(); } catch (error) { console.error('[queue] sweep failed', error.message); } }, 5000);
  // Picks up runs the screenshot monitor flagged 'continuing' (admin advanced to a new
  // page) and forks the resumed fill worker from here -- the main process, so it's
  // tracked in its own runWorkers map and "Stop this task" can find and kill it.
  setInterval(() => { try { sweepContinuingRuns(); } catch (error) { console.error('[continue] sweep failed', error.message); } }, 5000);
  // Pre-tailors resumes for jobs still sitting in a customer's queue, one at a time, so
  // they're already ready by the time that job is promoted and actually starts filling.
  setInterval(() => { try { sweepQueuedResumePrep(); } catch (error) { console.error('[queue-resume] sweep failed', error.message); } }, 5000);
});

process.once('SIGTERM', () => {
  // Preserve Chrome and durable progress on backend restart. Explicit Stop still closes it.
  for(const [id,worker] of stageWorkers) {
    try {process.kill(-worker.pid,'SIGKILL');} catch(error){if(error.code!=='ESRCH')console.error(error.message);}
    const run=getRunById(id);
    if(run && !['stopped','waiting','needs_input'].includes(run.status))updateRun(id,{status:'awaiting_auth',error:'Backend restarting. The live page will be inspected before continuing.'});
  }
  for(const monitor of stageMonitorWorkers.values()) {
    try {process.kill(-monitor.pid,'SIGKILL');} catch(error){if(error.code!=='ESRCH')console.error(error.message);}
  }
  process.exit(0);
});
