import { captureStageOneMonitor, analyzeCapturedFrame } from './stageOneMonitor.js';
import { runCli } from './playbookFill.js';
import { getRunById } from '../models/applyRunModel.js';
let stopping = false;
let analysisBusy = false;
process.on('disconnect', () => { stopping = true; process.exit(0); });
process.on('SIGTERM', () => { stopping = true; process.exit(0); });
process.once('message', async ({ id }) => {
  while (!stopping) {
    const started = Date.now();
    const run = getRunById(id);
    if (!run || run.status === 'stopped') break;
    try { const observation = await captureStageOneMonitor({ run, runCli:args=>runCli(args,{observation:true}), allowRecovery: false, captureOnly: true }); if (process.connected) process.send({ observation: { step: observation.step, message: observation.message }, id });
      if (process.env.APPLICATION_AGENT_MODE==='off' && observation.captured && !analysisBusy) { analysisBusy = true; analyzeCapturedFrame(run, observation).finally(() => { analysisBusy = false; }); } }
    catch { /* next observation retries; never mutate sign-in state */ }
    await new Promise((resolve) => setTimeout(resolve, Math.max(100, 10000 - (Date.now() - started))));
  }
  process.disconnect();
});
