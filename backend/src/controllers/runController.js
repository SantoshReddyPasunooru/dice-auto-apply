import { FEATURES } from '../config/index.js';
import * as profileService from '../services/profileService.js';
import * as runService from '../services/runService.js';

export async function status(req, res) {
  const connections = profileService.connectionStatus(req.profileEmail);
  res.json({
    ...connections,
    ollama: await runService.ollamaStatus(),
    processes: runService.processMap(req.profileEmail),
    profile: req.profileEmail,
  });
}

export function activity(req, res) {
  const lines = [];
  for (const feature of FEATURES) {
    for (const entry of runService.logs(req.profileEmail, feature).slice(-15)) {
      if (entry.line && !entry.line.startsWith('__')) lines.push({ ...entry, feature });
    }
  }
  lines.sort((a, b) => b.ts.localeCompare(a.ts));
  res.json(lines.slice(0, 50));
}

export function errors(req, res) {
  const lines = [];
  for (const feature of FEATURES) {
    for (const entry of runService.logs(req.profileEmail, feature)) {
      const line = entry.line.toLowerCase();
      if (['error', '✗', 'traceback', 'exception', 'failed', '✘'].some((word) => line.includes(word))) {
        lines.push({ ...entry, feature });
      }
    }
  }
  lines.sort((a, b) => b.ts.localeCompare(a.ts));
  res.json(lines.slice(0, 20));
}

export function logs(req, res) {
  if (!FEATURES.includes(req.params.feature)) {
    res.status(404).json([]);
    return;
  }
  res.json(runService.logs(req.profileEmail, req.params.feature));
}

export function stream(req, res) {
  const { feature } = req.params;
  if (!FEATURES.includes(feature)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  for (const entry of runService.logs(req.profileEmail, feature)) {
    res.write(`data: ${JSON.stringify(entry)}\n\n`);
  }
  const unsubscribe = runService.subscribe(req.profileEmail, feature, (entry) => {
    res.write(`data: ${JSON.stringify(entry)}\n\n`);
  });
  const keepalive = setInterval(() => res.write(': keepalive\n\n'), 25000);
  req.on('close', () => {
    clearInterval(keepalive);
    unsubscribe();
  });
}

export function start(req, res) {
  res.status(201).json(runService.start(req.params.feature, req.profileEmail, req.body || {}));
}

export function stop(req, res) {
  res.json(runService.stop(req.profileEmail, req.params.feature));
}
