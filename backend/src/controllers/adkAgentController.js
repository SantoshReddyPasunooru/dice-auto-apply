import * as agentService from '../services/adkAgentExecutionService.js';
import { listAdkTools, executeAdkTool } from '../services/adkToolAdapters.js';

export function list(req, res) {
  res.json(agentService.listAgentRuns(req.profileEmail, req.query.limit));
}

export function get(req, res) {
  res.json(agentService.getAgentRun(req.params.id, req.profileEmail));
}

export function create(req, res, next) {
  try { res.status(202).json(agentService.createAgentRun({ profileEmail: req.profileEmail, ...req.body })); }
  catch (error) { next(error); }
}

export function approvalRequest(req, res, next) {
  try { res.json(agentService.requestApproval(req.params.id, req.profileEmail, req.body?.action)); }
  catch (error) { next(error); }
}

export function approve(req, res, next) {
  try { res.json(agentService.approveAgentRun(req.params.id, req.profileEmail, req.body?.action)); }
  catch (error) { next(error); }
}

export function verify(req, res, next) {
  try { res.json(agentService.recordVerification(req.params.id, req.profileEmail, req.body || {})); }
  catch (error) { next(error); }
}

export function complete(req, res, next) {
  try { res.json(agentService.completeAgentRun(req.params.id, req.profileEmail, req.body || {})); }
  catch (error) { next(error); }
}

export function pause(req, res, next) {
  try { res.json(agentService.pauseAgentRun(req.params.id, req.profileEmail)); }
  catch (error) { next(error); }
}

export function resume(req, res, next) {
  try { res.json(agentService.resumeAgentRun(req.params.id, req.profileEmail)); }
  catch (error) { next(error); }
}

export function cancel(req, res, next) {
  try { res.json(agentService.cancelAgentRun(req.params.id, req.profileEmail, req.body?.reason)); }
  catch (error) { next(error); }
}

export function tools(req, res) {
  res.json(listAdkTools());
}

export function tool(req, res, next) {
  try { res.json(executeAdkTool({ name: req.params.name, profileEmail: req.profileEmail, args: req.body?.args, approved: req.body?.approved === true })); }
  catch (error) { next(error); }
}
