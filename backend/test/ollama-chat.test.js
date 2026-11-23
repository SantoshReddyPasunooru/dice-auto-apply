import assert from 'node:assert/strict';
import test from 'node:test';
import { chatDeepSeek, chatOllama } from '../src/services/ollamaChat.js';

test('apply chat uses OpenRouter Qwen 2.5 7B Instruct when a key is set', async () => {
  const calls = [];
  const result = await chatOllama({
    messages: [{ role: 'user', content: 'ping' }],
    apiKey: 'sk-or-v1-test',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { role: 'assistant', content: 'playwright-cli snapshot' } }],
        }),
      };
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-or-v1-test');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, 'qwen/qwen-2.5-7b-instruct');
  assert.equal(body.temperature, 0);
  assert.deepEqual(body.messages, [{ role: 'user', content: 'ping' }]);
  assert.equal(result.message.content, 'playwright-cli snapshot');
});

test('remaining-question chat uses DeepSeek on OpenRouter', async () => {
  const calls = [];
  const result = await chatDeepSeek({
    messages: [{ role: 'user', content: 'fill Country' }],
    apiKey: 'sk-or-v1-test',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { role: 'assistant', content: '{"Country":"United States"}' } }],
        }),
      };
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, 'deepseek/deepseek-chat');
  assert.equal(result.message.content, '{"Country":"United States"}');
});
