import test from 'node:test';
import assert from 'node:assert/strict';
import { openStageOneJob } from '../src/services/stageOneBrowser.js';
for (const signedIn of [true, false]) {
  test(`opens the selected job first and restores it when sign-in ${signedIn ? 'passes' : 'fails'}`, () => {
    const calls = [];
    const result = openStageOneJob({ jobUrl: 'https://employer.example/job/1', email: 'customer@example.com', session: 'stage1-test', flags: {}, open: (url) => calls.push(['open', url]), run: (args) => {
      calls.push(args);
      if (args.includes('tab-list')) return { status: 0, stdout: '- 0: (current) [](about:blank)' };
      if (args[2]?.includes('page.goto(job.href')) return { status: 0, stdout: '### Result\ntrue\n### Ran Playwright code' };
      if (args.includes('run-code')) return { status: 0, stdout: signedIn ? '### Result\n{"verified":true,"email":"customer@example.com"}' : '### Error\nSign-in required' };
      return { status: 0, stdout: '' };
    } });
    assert.equal(calls[0][1], 'about:blank');
    assert.match(calls[2][2], /https:\/\/employer\.example\/job\/1/);
    assert.deepEqual(calls.at(-1), ['-s=stage1-test', 'tab-select', '0']);
    assert.equal(Boolean(result.signinError), !signedIn);
  });
}

test('recognizes actual CLI current-tab markdown output', async () => {
  const { parseTabList } = await import('../src/services/playwrightCli.js');
  const tabs = parseTabList('### Result\n- 0: (current) [Job title](https://employer.example/job/1?x=123)\n### Events');
  assert.equal(tabs[0].selected, true);
  assert.equal(tabs[0].url, 'https://employer.example/job/1?x=123');
});
