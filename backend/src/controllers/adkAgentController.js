import * as agentService from '../services/adkAgentExecutionService.js';
import { listAdkTools, executeAdkTool } from '../services/adkToolAdapters.js';

function targetEmail(req) {
  return req.user?.role === 'admin'
    ? String(req.body?.profileEmail || req.query?.profileEmail || req.profileEmail).trim().toLowerCase()
    : req.profileEmail;
}

export function list(req, res) {
  res.json(agentService.listAgentRuns(targetEmail(req), req.query.limit));
}

export function get(req, res) {
  res.json(agentService.getAgentRun(req.params.id, targetEmail(req)));
}

export function create(req, res, next) {
  try { res.status(202).json(agentService.createAgentRun({ ...req.body, profileEmail: targetEmail(req) })); }
  catch (error) { next(error); }
}

export function approvalRequest(req, res, next) {
  try { res.json(agentService.requestApproval(req.params.id, targetEmail(req), req.body?.action)); }
  catch (error) { next(error); }
}

export function approve(req, res, next) {
  try { res.json(agentService.approveAgentRun(req.params.id, targetEmail(req), req.body?.action)); }
  catch (error) { next(error); }
}

export function verify(req, res, next) {
  try { res.json(agentService.recordVerification(req.params.id, targetEmail(req), req.body || {})); }
  catch (error) { next(error); }
}

export function complete(req, res, next) {
  try { res.json(agentService.completeAgentRun(req.params.id, targetEmail(req), req.body || {})); }
  catch (error) { next(error); }
}

export function pause(req, res, next) {
  try { res.json(agentService.pauseAgentRun(req.params.id, targetEmail(req))); }
  catch (error) { next(error); }
}

export function resume(req, res, next) {
  try { res.json(agentService.resumeAgentRun(req.params.id, targetEmail(req))); }
  catch (error) { next(error); }
}

export function cancel(req, res, next) {
  try { res.json(agentService.cancelAgentRun(req.params.id, targetEmail(req), req.body?.reason)); }
  catch (error) { next(error); }
}

export function tools(req, res) {
  res.json(listAdkTools());
}

export function tool(req, res, next) {
  try { res.json(executeAdkTool({ name: req.params.name, profileEmail: targetEmail(req), args: req.body?.args, approved: req.body?.approved === true })); }
  catch (error) { next(error); }
}
