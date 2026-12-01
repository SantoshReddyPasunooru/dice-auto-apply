import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-adk-phase4-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
process.env.HOME = path.join(tmpRoot, 'home');
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
fs.mkdirSync(process.env.HOME, { recursive: true });
fs.writeFileSync(path.join(tmpRoot, 'data', 'profiles.json'), JSON.stringify({ 'phase4@example.com': { name: 'Phase Four' } }));

const { initDatabase } = await import('../src/db/database.js');
const { saveProfile } = await import('../src/services/profileService.js');
const agent = await import('../src/services/adkAgentExecutionService.js');
const tools = await import('../src/services/adkToolAdapters.js');
initDatabase();
saveProfile('phase4@example.com', { email: 'phase4@example.com', name: 'Phase Four' });

test('agent run lifecycle requires independent verification before completion', () => {
  const created = agent.createAgentRun({ profileEmail: 'phase4@example.com', goal: 'prepare an application plan', mode: 'active' });
  assert.equal(created.status, 'planning');
  assert.throws(() => agent.completeAgentRun(created.id, 'phase4@example.com'), /verification is required/);
  const approval = agent.requestApproval(created.id, 'phase4@example.com', 'browser.submit');
  assert.equal(approval.status, 'awaiting_approval');
  const approved = agent.approveAgentRun(created.id, 'phase4@example.com', 'browser.submit');
  assert.equal(approved.status, 'running');
  const verified = agent.recordVerification(created.id, 'phase4@example.com', { page_state: 'final_review', proof: 'captured' });
  assert.ok(verified.verified_at);
  assert.equal(agent.completeAgentRun(created.id, 'phase4@example.com', { summary: 'verified' }).status, 'completed');
});

test('ownership and tool approval are enforced', () => {
  const created = agent.createAgentRun({ profileEmail: 'phase4@example.com', goal: 'inspect profile' });
  assert.throws(() => agent.getAgentRun(created.id, 'other@example.com'), /not found/);
  assert.throws(() => agent.approveAgentRun(agent.requestApproval(created.id, 'phase4@example.com', 'browser.submit').id, 'phase4@example.com', 'browser.submit'), /active agent mode/);
  assert.throws(() => tools.executeAdkTool({ name: 'legacy.workflow.start', profileEmail: 'phase4@example.com', args: { feature: 'dice_apply' } }), /approval/);
  assert.equal(tools.executeAdkTool({ name: 'profile.read', profileEmail: 'phase4@example.com' }).email, 'phase4@example.com');
});
