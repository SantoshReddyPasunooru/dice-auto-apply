import { executeContinueRun, executeLaunchRun, executeResumeRun } from './applyRunService.js';
process.once('message', async ({ action, args }) => {
  try {
    if (action === 'launch') await executeLaunchRun(...args);
    else if (action === 'resume') await executeResumeRun(...args);
    else if (action === 'continue') await executeContinueRun(...args);
    else throw new Error('Unknown apply worker action');
    process.exit(0);
  } catch (error) {
    console.error('[apply worker]', error);
    process.exit(1);
  }
});
