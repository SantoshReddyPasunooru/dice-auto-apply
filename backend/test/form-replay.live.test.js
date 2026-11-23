import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { replayBoundForm } from '../src/services/formReplay.js';

test('real Playwright fills a local form from the bound playbook', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'form-replay-'));
  const resume = path.join(dir, 'resume.pdf');
  const htmlPath = path.join(dir, 'apply.html');
  fs.writeFileSync(resume, 'resume');
  fs.writeFileSync(htmlPath, `<!doctype html>
<html><body>
<form onsubmit="event.preventDefault(); document.body.innerHTML='Thank you for applying';">
  <label>First Name <input name="first" /></label>
  <label>Email <input name="email" /></label>
  <label>Country <select name="country"><option></option><option>United States</option></select></label>
  <label><input type="checkbox" /> By checking this box, I consent</label>
  <input type="file" />
  <button type="submit">Submit application</button>
</form>
</body></html>`);
  const url = `file://${htmlPath}`;
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const result = await replayBoundForm({
    playbook: [
      `Open the URL - ${url}`,
      'First Name* - fill - Santosh',
      'Email* - fill - santo@example.com',
      'Country - select - United States',
      `Resume/CV* - attach - ${resume}`,
      'By checking this box, I consent - check - checked',
    ].join('\n'),
    headed: false,
    pageFactory: async () => ({ page, close: () => browser.close() }),
  });
  assert.equal(result.confirmed, true);
  assert.deepEqual(result.filled, [
    'Resume/CV',
    'First Name',
    'Email',
    'Country',
    'By checking this box, I consent',
  ]);
});

test('Greenhouse-style Attach pill does not need a native file dialog', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'form-replay-gh-'));
  const resume = path.join(dir, 'SANTOSHREDDYP_RESUME.docx');
  const htmlPath = path.join(dir, 'apply.html');
  fs.writeFileSync(resume, 'resume');
  fs.writeFileSync(htmlPath, `<!doctype html>
<html><body>
<form onsubmit="event.preventDefault(); document.body.innerHTML='Thank you for applying';">
  <label>First Name <input /></label>
  <div role="group" aria-label="Resume/CV">
    <button type="button" class="btn" onclick="document.getElementById('resume')?.remove()">Attach</button>
    <label class="visually-hidden" for="resume">Attach</label>
    <input id="resume" class="visually-hidden" type="file" accept=".pdf,.doc,.docx,.txt,.rtf" />
  </div>
  <button type="submit">Submit application</button>
</form>
</body></html>`);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const result = await replayBoundForm({
    playbook: [
      `Open the URL - file://${htmlPath}`,
      'First Name* - fill - Santosh',
      `Resume/CV* - attach - ${resume}`,
    ].join('\n'),
    headed: false,
    submit: false,
    pageFactory: async () => ({ page, close: async () => {} }),
  });
  const uploaded = await page.locator('#resume').evaluate((el) => el.files?.[0]?.name || '');
  assert.equal(uploaded, 'SANTOSHREDDYP_RESUME.docx');
  assert.equal(await page.locator('#resume').count(), 1);
  await browser.close();
});
