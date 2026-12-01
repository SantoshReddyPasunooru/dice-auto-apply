import * as applyRunService from '../services/applyRunService.js';

export async function start(req, res, next) {
  try {
    const result = await applyRunService.startRuns(req.user, req.body || {});
    res.status(202).json(result);
  } catch (error) {
    next(error);
  }
}

export function list(req, res, next) {
  try {
    const runs = applyRunService.listRuns(req.user, {
      url: req.query.url,
      date: req.query.date,
    });
    res.json({ runs });
  } catch (error) {
    next(error);
  }
}

export function dashboard(req, res, next) {
  try {
    res.json(applyRunService.dashboardRuns(req.user));
  } catch (error) {
    next(error);
  }
}

export async function stop(req, res, next) {
  try {
    const result = await applyRunService.stopRun(req.user, Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export function focus(req, res, next) {
  try {
    const result = applyRunService.focusRun(req.user, Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export function retry(req, res, next) {
  try {
    const run = applyRunService.retryRun(req.user, Number(req.params.id));
    res.json(run);
  } catch (error) {
    next(error);
  }
}

export async function resume(req, res, next) {
  try {
    // Fire-and-forget: kick off the resume and immediately return 200.
    applyRunService.resumeRun(req.user, Number(req.params.id))
      .then(() => {})
      .catch((err) => console.error('[resume]', err));
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

export async function stopAll(req, res, next) {
  try { res.json(await applyRunService.stopAllRuns(req.user)); }
  catch (error) { next(error); }
}

export async function closeChrome(req, res, next) {
  try { res.json(await applyRunService.closeCustomerChrome(req.user, req.body?.email)); }
  catch (error) { next(error); }
}

export async function clearFailed(req, res, next) {
  try { res.json(await applyRunService.clearFailedRuns(req.user, req.body?.email)); }
  catch (error) { next(error); }
}

export async function clearDashboard(req, res, next) {
  try { res.json(await applyRunService.clearDashboardForEmail(req.user, req.body?.email)); }
  catch (error) { next(error); }
}

export async function pause(req, res, next) {
  try {
    const result = await applyRunService.pauseRun(req.user, Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function pauseAll(req, res, next) {
  try { res.json(await applyRunService.pauseAllRuns(req.user, req.body?.email)); }
  catch (error) { next(error); }
}

export async function continueTask(req, res, next) {
  try {
    const result = await applyRunService.continueRun(req.user, Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function uploadResume(req, res, next) {
  try {
    const result = await applyRunService.uploadResumeForRun(req.user, Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function pickAndUploadResume(req, res, next) {
  try {
    const result = await applyRunService.pickAndUploadResumeForRun(req.user, Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function captureScreenshot(req, res, next) {
  try {
    const result = await applyRunService.captureRunScreenshotNow(req.user, Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function captureAllScreenshots(req, res, next) {
  try {
    const result = await applyRunService.captureAllTabScreenshots(req.user, req.body?.email);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function markSubmitted(req, res, next) {
  try {
    const result = await applyRunService.markRunSubmittedForRun(req.user, Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

