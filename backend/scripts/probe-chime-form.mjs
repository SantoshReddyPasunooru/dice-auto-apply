import { chromium } from 'playwright';
import fs from 'node:fs';
import { replayBoundForm } from '../src/services/formReplay.js';

const playbook = fs.readFileSync(
  '/Users/santoshreddypasunooru/dice-auto-apply/data/workflows/chime/jobs/8a20c1c8f0ed/profiles/1/playbook.md',
  'utf8',
);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
try {
  const result = await replayBoundForm({
    playbook,
    headed: false,
    submit: false,
    pageFactory: async () => ({ page, close: async () => {} }),
  });
  console.log(JSON.stringify({ filled: result.filled, url: page.url(), dryRun: result.dryRun }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ error: String(error.message || error).split('\n')[0], url: page.url() }, null, 2));
} finally {
  await browser.close();
}
