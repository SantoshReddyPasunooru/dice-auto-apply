import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-cmd-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');
process.env.HOME = path.join(tmpRoot, 'home');
fs.mkdirSync(process.env.HOME, { recursive: true });

const { buildCommand } = await import('../src/services/runService.js');

test('dice apply command includes relevance flags and ANY date', () => {
  const cmd = buildCommand('dice_apply', 'a@x.com', {
    query: 'gen ai, llm engineer',
    date: '',
    easy_apply: true,
    experience_levels: ['entry'],
    max_required_years: 4,
    exclude: 'ios, pega',
    work_types: ['remote', 'hybrid'],
    min_relevance: 0.55,
    target_roles: 'GenAI engineer',
  });
  const text = cmd.join(' ');
  assert.match(text, /automation\.dice\.main/);
  assert.match(text, /--query gen ai, llm engineer/);
  assert.match(text, /--date ANY/);
  assert.match(text, /--exclude ios, pega/);
  assert.doesNotMatch(text, /--exclude-titles/);
  assert.doesNotMatch(text, /--include-titles/);
  assert.match(text, /--work-types remote,hybrid/);
  assert.match(text, /--min-relevance 0.55/);
  assert.match(text, /--target-roles GenAI engineer/);
});

test('dice login does not require relevance flags', () => {
  const cmd = buildCommand('dice_apply', 'a@x.com', { login: true });
  assert.deepEqual(cmd.slice(1), ['-m', 'automation.dice.main', '--login', '--profile', 'a@x.com']);
});
