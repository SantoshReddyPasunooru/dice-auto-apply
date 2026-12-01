import test from 'node:test';
import assert from 'node:assert/strict';
import * as agentRunsModule from '../src/modules/agent-runs/index.js';
import { AGENT_RUN_STATUSES, errorEnvelope } from '../src/modules/shared/contracts.js';

test('phase seven backend module facade exposes the existing agent-run boundary', () => {
  for (const name of ['list', 'get', 'create', 'approve', 'verify', 'complete']) assert.equal(typeof agentRunsModule[name], 'function');
});

test('phase seven contracts provide a stable redacted error shape', () => {
  assert.ok(AGENT_RUN_STATUSES.includes('waiting_approval'));
  assert.deepEqual(errorEnvelope('approval_required', 'Approval required'), {
    code: 'approval_required', message: 'Approval required', retryable: false, details: {},
  });
});
