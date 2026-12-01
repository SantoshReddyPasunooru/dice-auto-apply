import { careerSiteSearch } from '../services/careerSiteSearch.js';
import { isWorkdayJob } from '../services/atsRouting.js';
import { strictProfileReadiness } from '../services/strictProfileReadiness.js';
import { saveWorkflowAnswers, proposeWorkflowAnswers } from '../services/workflowQuestions.js';
import { approveStageOneAction } from '../services/stageOneActions.js';
import { getRunById } from '../models/applyRunModel.js';
import { monitorStatus, monitorPath } from '../services/stageOneMonitor.js';
import { startStageOne, stageOneReadiness, ensureStageMonitor } from '../services/stageOneService.js';
import { ensureRunScreenshotMonitor } from '../services/runScreenshotMonitor.js';
import { saveApplicationPassword, getApplicationPassword } from '../services/applicationPasswordService.js';
import { Router } from 'express';
import multer from 'multer';
import * as applyRunController from '../controllers/applyRunController.js';
import * as customerCredentialModel from '../models/customerCredentialModel.js';
import * as authController from '../controllers/authController.js';
import * as companyController from '../controllers/companyController.js';
import * as flowController from '../controllers/flowController.js';
import * as gmailProfileController from '../controllers/gmailProfileController.js';
import * as gmailInboxController from '../controllers/gmailInboxController.js';
import * as recruiterExtractionController from '../controllers/recruiterExtractionController.js';
import * as jobController from '../controllers/jobController.js';
import * as jobLinkController from '../controllers/jobLinkController.js';
import * as jobPickController from '../controllers/jobPickController.js';
import * as profileController from '../controllers/profileController.js';
import * as resumeOptimizeController from '../controllers/resumeOptimizeController.js';
import * as recruiterController from '../controllers/recruiterController.js';
import * as reportController from '../controllers/reportController.js';
import * as resumeController from '../controllers/resumeController.js';
import * as runController from '../controllers/runController.js';
import * as adkAgentController from '../controllers/adkAgentController.js';
import * as migrationController from '../controllers/migrationController.js';
import * as setupController from '../controllers/setupController.js';
import * as chromeProfileService from '../services/chromeProfileService.js';
import * as profileService from '../services/profileService.js';
import { requireAuth } from '../middleware/http.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const api = Router();

api.get('/health', (req, res) => res.json({ ok: true }));
api.post('/auth/register', authController.register);
api.post('/auth/login', authController.login);
api.post('/auth/logout', authController.logout);
api.get('/auth/me', authController.me);

api.use(requireAuth);

api.get('/profile/readiness', (req,res,next)=> {
  try {
    if(req.user?.role!=='admin') return res.status(403).json({error:'Admin access required'});
    const person=profileService.listCustomers().find(customer=>customer.email===req.query.email);
    if(!person) return res.status(404).json({error:'Customer not found'});
    res.json(strictProfileReadiness(person));
  } catch(error) { next(error); }
});
api.get('/application-password', (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!profileService.listCustomers().some((p) => p.email === email)) return res.status(404).json({ error: 'Customer not found' });
    const scope = String(req.query.scope || 'default');
    if (!/^[a-z0-9.-]+$/i.test(scope)) return res.status(400).json({ error: 'Invalid employer' });
    const password = getApplicationPassword(email, scope);
    res.set('Cache-Control', 'no-store');
    res.json({ saved: Boolean(password), ...(req.query.reveal === 'true' ? { password } : {}) });
  } catch (error) { next(error); }
});
api.post('/application-password', (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!profileService.listCustomers().some((p) => p.email === email)) return res.status(404).json({ error: 'Customer not found' });
    const scope = String(req.body.scope || 'default');
    if (!/^[a-z0-9.-]+$/i.test(scope)) return res.status(400).json({ error: 'Invalid employer' });
    saveApplicationPassword(email, req.body.password, scope);
    res.json({ saved: true });
  } catch (error) { next(error); }
});
api.post('/stage-one/:id/answers/propose', async (req,res,next)=> {
  try { res.json(await proposeWorkflowAnswers(req.user,Number(req.params.id))); } catch(error) { next(error); }
});
api.post('/stage-one/:id/answers', (req, res, next) => {
  try { res.json(saveWorkflowAnswers(req.user, Number(req.params.id), req.body.answers)); }
  catch (error) { next(error); }
});
api.post('/stage-one/:id/action', async (req, res, next) => {
  try { res.json(await approveStageOneAction(req.user, Number(req.params.id), req.body.action, req.body.capturedAt)); }
  catch (error) { next(error); }
});
api.get('/stage-one/:id/monitor', (req, res, next) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  res.set('Cache-Control', 'no-store');
  if (req.query.image === 'true') return res.sendFile(monitorPath(req.params.id), (error) => { if (error) next(error); });
  try {
    const run = getRunById(Number(req.params.id));
    if (run && run.status !== 'stopped') {
      if (isWorkdayJob(run.job_url)) ensureStageMonitor(run.id);
      else ensureRunScreenshotMonitor(run.id);
    }
    res.json(monitorStatus(req.params.id));
  } catch (error) { next(error); }
});
api.get('/stage-one/readiness', (req, res, next) => {
  try { res.json(stageOneReadiness(req.user, req.query.email, req.query.url)); }
  catch (error) { next(error); }
});
api.post('/stage-one/start', (req, res, next) => {
  try { res.status(202).json(startStageOne(req.user, req.body)); }
  catch (error) { next(error); }
});

api.post('/chrome-profiles/setup', async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Only an admin can set up customer Chrome' });
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!profileService.listCustomers().some((customer) => customer.email === email)) return res.status(400).json({ error: 'Customer not found' });
    const action = req.body.action;
    if (!['open', 'verify'].includes(action)) return res.status(400).json({ error: 'Invalid setup action' });
    await chromeProfileService.setupCustomerChrome(email, action);
    if (action === 'verify') profileService.saveProfile(email, { chrome_profile: 'Customer automation' });
    res.json({ ok: true, verified: action === 'verify' });
  } catch (error) { next(error); }
});

api.get('/chrome-profiles', (req, res) => {
  res.json(chromeProfileService.listChromeProfiles());
});

api.get('/profiles', profileController.list);
api.post('/profiles', profileController.create);
api.get('/profile', profileController.get);
api.post('/profile', profileController.save);
api.delete('/profile', profileController.remove);
api.post('/profile/job-answers/fill', profileController.fillJobAnswers);
api.get('/gmail-profiles', gmailProfileController.list);
api.post('/gmail-profiles/register', gmailProfileController.register);
api.post('/gmail-profiles/authorize', gmailProfileController.authorize);
api.get('/gmail-profiles/authorization-url', gmailProfileController.authorizationUrl);
api.post('/gmail-profiles/refresh', gmailProfileController.refresh);
api.post('/gmail-profiles/pause', gmailProfileController.pause);
api.post('/gmail-profiles/resume', gmailProfileController.resume);
api.post('/gmail-profiles/revoke', gmailProfileController.revoke);
api.post('/gmail-profiles/disable', gmailProfileController.disable);
api.post('/gmail-profiles/enable', gmailProfileController.enable);
api.get('/gmail-inbox', gmailInboxController.review);
api.post('/gmail-inbox/sync', gmailInboxController.sync);
api.get('/gmail-recruiters', recruiterExtractionController.extract);
api.post('/gmail-recruiters/extract', recruiterExtractionController.extract);
api.get('/profile/job-resume', resumeOptimizeController.score);
api.post('/profile/job-resume/description', resumeOptimizeController.saveDescription);
api.post('/profile/job-resume/optimize', resumeOptimizeController.optimize);
api.post('/profile/job-resume/open', resumeOptimizeController.openResume);
api.post('/profile/job-resume/reject', resumeOptimizeController.rejectJob);
api.delete('/profile/job-resume/reject', resumeOptimizeController.unRejectJob);
api.get('/job-resume-preps', resumeOptimizeController.list);

api.post('/career-site-searches', (req, res) => {
  res.status(202).json(careerSiteSearch.start(req.user, req.body));
});
api.get('/career-site-searches/:id', (req, res) => {
  res.json(careerSiteSearch.get(req.user, req.params.id));
});

api.get('/job-links', jobLinkController.list);
api.post('/job-links', jobLinkController.save);
api.post('/job-links/bulk', jobLinkController.saveBulk);
api.delete('/job-links', jobLinkController.clear);
api.get('/reports/daily', reportController.daily);
api.post('/reports/analyze-evidence', upload.array('screenshots'), reportController.analyzeEvidence);
api.post('/reports/remove', reportController.remove);
api.get('/reports/runs/:id/screenshot', reportController.proofScreenshot);
api.get('/job-picks', jobPickController.list);
api.put('/job-picks', jobPickController.save);
api.post('/job-picks/read', jobPickController.read);
api.get('/job-picks/gaps', jobPickController.gaps);
api.post('/job-picks/fill-profiles', jobPickController.fillProfiles);
api.post('/job-picks/save-answers', jobPickController.saveAnswers);
api.post('/job-picks/optimize-all', jobPickController.optimizeAll);

api.post('/apply-runs/stop-all', applyRunController.stopAll);
api.post('/apply-runs/close-chrome', applyRunController.closeChrome);
api.post('/apply-runs/clear-failed', applyRunController.clearFailed);
api.post('/apply-runs/clear-dashboard', applyRunController.clearDashboard);
api.post('/apply-runs/capture-all-screenshots', applyRunController.captureAllScreenshots);
api.post('/apply-runs/pause-all', applyRunController.pauseAll);
api.post('/apply-runs/start', applyRunController.start);
api.get('/apply-runs', applyRunController.list);
api.get('/apply-runs/dashboard', applyRunController.dashboard);
api.post('/apply-runs/:id/stop', applyRunController.stop);
api.post('/apply-runs/:id/focus', applyRunController.focus);
api.post('/apply-runs/:id/retry', applyRunController.retry);
api.post('/apply-runs/:id/resume', applyRunController.resume);
api.post('/apply-runs/:id/pause', applyRunController.pause);
api.post('/apply-runs/:id/continue', applyRunController.continueTask);
api.post('/apply-runs/:id/upload-resume', applyRunController.uploadResume);
api.post('/apply-runs/:id/pick-upload-resume', applyRunController.pickAndUploadResume);
api.post('/apply-runs/:id/capture-screenshot', applyRunController.captureScreenshot);
api.post('/apply-runs/:id/mark-submitted', applyRunController.markSubmitted);

// Customer saved credentials
api.get('/customers/:id/credentials', (req, res, next) => {
  try {
    const rows = customerCredentialModel.listCredentials(Number(req.params.id));
    res.json(rows.map((r) => ({
      id: r.id,
      domain: r.company_domain,
      login_email: r.login_email,
      last_used_at: r.last_used_at,
    })));
  } catch (error) {
    next(error);
  }
});
api.delete('/customers/:id/credentials/:credId', (req, res, next) => {
  try {
    customerCredentialModel.deleteCredential(Number(req.params.credId));
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

api.get('/status', runController.status);
api.get('/agent-runs', adkAgentController.list);
api.post('/agent-runs', adkAgentController.create);
api.get('/agent-runs/:id', adkAgentController.get);
api.post('/agent-runs/:id/approval-request', adkAgentController.approvalRequest);
api.post('/agent-runs/:id/approve', adkAgentController.approve);
api.post('/agent-runs/:id/verify', adkAgentController.verify);
api.post('/agent-runs/:id/complete', adkAgentController.complete);
api.post('/agent-runs/:id/pause', adkAgentController.pause);
api.post('/agent-runs/:id/resume', adkAgentController.resume);
api.post('/agent-runs/:id/cancel', adkAgentController.cancel);
api.get('/agent-tools', adkAgentController.tools);
api.post('/agent-tools/:name', adkAgentController.tool);
api.get('/migration/readiness', migrationController.readiness);
api.get('/activity', runController.activity);
api.get('/errors', runController.errors);
api.get('/logs/:feature', runController.logs);
api.get('/stream/:feature', runController.stream);
api.post('/run/:feature', runController.start);
api.post('/stop/:feature', runController.stop);

api.get('/jobs', jobController.dice);
api.get('/dice/session', jobController.diceSession);
api.get('/company-jobs', jobController.companies);
api.get('/handshake-jobs', jobController.handshake);
api.get('/linkedin-applied-jobs', jobController.linkedin);
api.get('/stats', jobController.stats);
api.get('/recruiters', recruiterController.list);

api.get('/companies', companyController.list);
api.get('/company-groups', companyController.groups);
api.get('/flow', flowController.snapshot);
api.post('/flow/start', flowController.start);
api.post('/flow/open', flowController.open);
api.post('/flow/answers', flowController.answers);
api.post('/flow/pick-resume', flowController.pickResume);
api.post('/flow/stop', flowController.stop);
api.post('/flow/replay', flowController.replay);
api.post('/flow/continue-resume', flowController.continueResume);
api.post('/flow/hitl', flowController.hitl);
api.get('/company-workflows', companyController.watched);
api.post('/companies/workflow/fetch-jd', companyController.fetchJd);
api.post('/companies/workflow/fetch-page', companyController.fetchPage);
api.post('/companies/workflow/extract-jd', companyController.extractJd);
api.post('/companies/workflow/match-customers', companyController.matchCustomers);
api.post('/companies/workflow/optimize-resumes', companyController.optimizeResumes);
api.get('/companies/:company/workflow', companyController.workflow);
api.get('/companies/:company/workflow/screenshot', companyController.screenshot);
api.put('/companies/:company/workflow/playbook', companyController.savePlaybook);
api.post('/companies/:company/workflow/run', companyController.resumeWorkflow);
api.post('/companies/:company/workflow/start', companyController.startWorkflow);
api.post('/companies/:company/workflow/stop', companyController.stopWorkflow);
api.post('/companies/:company/workflow/upload-resume', companyController.uploadResume);
api.get('/workflow/thread/:threadId', companyController.getThread);
api.get('/linkedin-config', resumeController.linkedinConfig);

api.get('/resumes', resumeController.resumes);
api.post('/resumes/upload', upload.array('resumes'), resumeController.uploadResumes);
api.post('/resumes/default', resumeController.defaultResume);
api.get('/documents', resumeController.documents);
api.post('/documents/upload', upload.array('documents'), resumeController.uploadDocuments);
api.delete('/documents', resumeController.removeDocument);
api.get('/resume-tailor/employers', resumeController.tailorEmployers);
api.get('/resume-tailor/history', resumeController.tailorHistory);
api.post('/resume-tailor/preview', resumeController.tailorPreview);
api.post('/resume-tailor/finalize', resumeController.tailorFinalize);

api.get('/setup/status', setupController.status);
api.post('/setup/profile', setupController.profile);
api.post('/setup/resume', upload.single('resume'), setupController.resume);
api.post('/setup/gmail-creds', upload.single('creds'), setupController.gmail);
api.post('/setup/complete', setupController.complete);

export default api;
