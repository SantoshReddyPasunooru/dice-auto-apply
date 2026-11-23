import test from 'node:test';
import assert from 'node:assert/strict';
import { isWorkdayJob } from '../src/services/atsRouting.js';
test('routes Workday career domains to sign-in-only workflow', () => {
  assert.equal(isWorkdayJob('https://employer.wd5.myworkdayjobs.com/en-US/jobs/job/123'), true);
  assert.equal(isWorkdayJob('https://wd5.myworkdaysite.com/recruiting/employer/jobs'), true);
});
test('does not route lookalikes or unrelated ATS domains', () => {
  for (const url of ['https://myworkdayjobs.com.evil.example/job','https://example.com/?url=myworkdayjobs.com','not a url','https://boards.greenhouse.io/job']) assert.equal(isWorkdayJob(url), false);
});
