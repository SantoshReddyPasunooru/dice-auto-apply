import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-phase6-readiness-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
process.env.DICE_DB_PATH = path.join(tmpRoot, 'data', 'app.db');
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
const { migrationReadiness } = await import('../src/services/migrationReadinessService.js');

test('readiness report never reads secret values and identifies missing release files', () => {
  fs.mkdirSync(path.join(tmpRoot, 'adk', 'job_auto_apply'), { recursive: true });
  fs.writeFileSync(path.join(tmpRoot, 'adk', 'job_auto_apply', 'agent.py'), 'GOOGLE_API_KEY=must-not-be-read');
  const report = migrationReadiness();
  assert.equal(report.secret_paths.every((entry) => entry.values_read === false), true);
  assert.ok(report.missing.length > 0);
  assert.equal(report.safety_gates.independent_verification_required, true);
});
