import assert from 'node:assert/strict';
import test from 'node:test';

test('worker IPC paths use guarded source files', async () => {
  const fs = await import('node:fs/promises');
  const source = await fs.readFile(new URL('../src/services/stageOneMonitorWorker.js', import.meta.url), 'utf8');
  assert.match(source, /function sendToParent/);
  assert.match(source, /process\.send\(message, \(error\) =>/);
  assert.match(source, /process\.on\('error'/);
});
