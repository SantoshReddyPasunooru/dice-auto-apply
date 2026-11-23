import * as flowService from '../services/flowService.js';

export function snapshot(req, res) {
  res.json(flowService.snapshot({
    role: req.user.role,
    profileId: req.profileId,
    profileEmail: req.profileEmail,
    company: req.query.company || '',
    applicantId: req.query.profile_id,
  }));
}

export function start(req, res) {
  res.status(201).json(flowService.startApply({
    role: req.user.role,
    profileId: req.profileId,
    profileEmail: req.profileEmail,
    body: req.body || {},
  }));
}

export async function open(req, res) {
  res.json(await flowService.openApply({
    role: req.user.role,
    profileId: req.profileId,
    profileEmail: req.profileEmail,
    body: req.body || {},
  }));
}

export function answers(req, res) {
  res.json(flowService.confirmAnswers({
    role: req.user.role,
    profileId: req.profileId,
    body: req.body || {},
  }));
}

export function pickResume(req, res) {
  res.json(flowService.pickResume({
    role: req.user.role,
    profileId: req.profileId,
    body: req.body || {},
  }));
}

export async function stop(req, res) {
  res.json(await flowService.stopRecording({
    role: req.user.role,
    profileId: req.profileId,
    body: req.body || {},
  }));
}

export async function replay(req, res) {
  const { finished, ...payload } = await flowService.replayOthers({
    role: req.user.role,
    profileId: req.profileId,
    body: req.body || {},
    wait: false,
  });
  res.json(payload);
}

export async function continueResume(req, res) {
  res.json(await flowService.continueResume({
    role: req.user.role,
    profileId: req.profileId,
    body: req.body || {},
    wait: false,
  }));
}

export async function hitl(req, res) {
  const { finished, ...payload } = await flowService.resumeHitl({
    role: req.user.role,
    profileId: req.profileId,
    body: req.body || {},
    wait: false,
  });
  res.json(payload);
}
