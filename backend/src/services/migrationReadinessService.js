import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index.js';

const REQUIRED_FILES = [
  'docs/migration/phase-1/README.md',
  'docs/migration/phase-3/secret-inventory.md',
  'docs/migration/phase-4/README.md',
  'docs/migration/phase-5/README.md',
  'adk/pyproject.toml',
  'adk/job_auto_apply/agent.py',
  'backend/src/services/adkAgentExecutionService.js',
  'backend/src/services/adkToolAdapters.js',
  'frontend/src/components/AgentRunPanel.jsx',
  'frontend/src/api/agentRuns.js',
];

const SECRET_PATHS = ['.env', 'data/gmail_credentials.json', 'data/gmail_token.json', 'data/application-secrets', 'data/employer-accounts'];

function exists(relativePath) {
  return fs.existsSync(path.join(config.projectRoot, relativePath));
}

export function migrationReadiness() {
  const required = REQUIRED_FILES.map((file) => ({ file, present: exists(file) }));
  const secrets = SECRET_PATHS.map((file) => ({ path: file, present: exists(file), values_read: false }));
  const missing = required.filter((item) => !item.present).map((item) => item.file);
  return {
    generated_at: new Date().toISOString(),
    status: missing.length ? 'blocked' : 'ready_for_staged_rollout',
    required_files: required,
    secret_paths: secrets,
    safety_gates: {
      approval_required_for_high_impact: true,
      independent_verification_required: true,
      legacy_workflows_preserved: true,
      live_browser_provider_parity: 'evidence_required',
    },
    evidence_required_before_production: [
      'fresh backup and restore verification',
      'live browser/provider parity run in a disposable account',
      'security and failure test report',
      'operator approval of rollback window',
    ],
    missing,
  };
}
