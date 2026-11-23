import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { isConfirmation } from './applyJudge.js';
import { extractQuestions, remainingRequired } from './formQuestions.js';
import { parsePlaybookAnswers } from './playbookFill.js';
import { fieldForLabel, usableResumePath } from './playbookTemplate.js';

export const FILL_PACE = {
  afterField: 350,
  afterComboClick: 450,
  optionPoll: 180,
  optionTimeout: 2200,
  typeDelay: 90,
};

export function playbookUrl(playbook) {
  return String(playbook || '').match(/Open the URL\s*-\s*(\S+)/i)?.[1] || '';
}

export function comboStartIndex({ label, value, count }) {
  if (Number(count) > 1 && /country/i.test(label || '') && !/^\+\d/.test(String(value || ''))) return 1;
  return 0;
}

export function searchTerms(wanted, label = '') {
  const text = String(wanted || '').trim();
  const terms = [];
  const add = (value) => {
    const next = String(value || '').trim();
    if (next && !terms.some((row) => row.toLowerCase() === next.toLowerCase())) terms.push(next);
  };
  if (/location|city/i.test(label || '')) {
    add(text.split(',')[0]);
    add(text);
    return terms;
  }
  add(text);
  add(text.split(/[,\s(/]+/)[0]);
  if (/country/i.test(label || '') && /united states|usa/i.test(text)) {
    add('United States');
    add('United States of America');
    add('USA');
  }
  const syn = { male: 'Man', female: 'Woman', man: 'Male', woman: 'Female' };
  add(syn[normalize(text)]);
  return terms;
}

export function bestOptionText(options, wanted) {
  const want = normalize(wanted);
  const list = (options || []).map((row) => String(row || '').trim()).filter(Boolean);
  if (!want || !list.length) return '';
  let best = '';
  let score = 0;
  for (const text of list) {
    const next = optionScore(normalize(text), want);
    if (next > score) {
      score = next;
      best = text;
    }
  }
  if (score >= 50) return best;
  return list.find((text) => /decline|prefer not|do not wish|don't wish|not listed/i.test(text)) || '';
}

const liveSessions = new Map();

export function rememberLiveSession(key, session) {
  if (!key || !session) return;
  let url = '';
  try {
    url = session.page?.url?.() || '';
  } catch {
    url = '';
  }
  const live = { session, snapshot: '', formSnapshot: '', url, title: '' };
  liveSessions.set(key, live);
  pollLiveSession(key);
}

export function forgetLiveSession(key) {
  if (key) liveSessions.delete(key);
}

export function closeLiveSession(key) {
  if (!key) return;
  const live = liveSessions.get(key);
  forgetLiveSession(key);
  try {
    const result = live?.session?.close?.();
    if (result && typeof result.then === 'function') result.catch(() => {});
  } catch {
    // The headed window may already be gone.
  }
}

export function getLiveSession(key) {
  return liveSessions.get(key) || null;
}

export function watchablePage(page) {
  if (!page) return false;
  try {
    if (typeof page.isClosed === 'function' && page.isClosed()) return false;
    const url = typeof page.url === 'function' ? page.url() : '';
    if (url && /about:blank/i.test(url)) return false;
    return true;
  } catch {
    return false;
  }
}

export function usableFormPage(page) {
  if (!watchablePage(page)) return false;
  try {
    const url = typeof page.url === 'function' ? page.url() : '';
    if (url && /confirmation|thank/i.test(url)) return false;
    return true;
  } catch {
    return false;
  }
}

export function liveWatchState(key) {
  const live = liveSessions.get(key);
  if (!live) return null;
  if (!live.url && !live.snapshot && !live.formSnapshot) return null;
  return {
    url: live.url,
    title: live.title || '',
    snapshot: live.snapshot || '',
    form_snapshot: live.formSnapshot || '',
  };
}

async function pollLiveSession(key) {
  const live = liveSessions.get(key);
  const page = live?.session?.page;
  if (!watchablePage(page)) {
    if (live) forgetLiveSession(key);
    return;
  }
  try {
    live.url = typeof page.url === 'function' ? page.url() : live.url;
    try {
      live.title = (await Promise.resolve(page.title?.())) || live.title;
    } catch {
      // title() is optional on test pages
    }
    live.snapshot = page.ariaSnapshot
      ? await page.ariaSnapshot({ mode: 'ai', timeout: 2000 })
      : '';
    if (extractQuestions(live.snapshot).length) live.formSnapshot = live.snapshot;
  } catch {
    // The headed page may be mid-navigation while the inspector polls.
  }
  if (liveSessions.get(key) === live) {
    const timer = setTimeout(() => pollLiveSession(key), 1500);
    timer.unref?.();
  }
}

export async function replayBoundForm({
  playbook,
  headed = true,
  pageFactory,
  onProgress,
  chat,
  submit = true,
  probe = false,
  liveKey = '',
  debugPort = 0,
  onBrowser,
  reusePage = false,
} = {}) {
  const url = playbookUrl(playbook);
  const parsed = parsePlaybookAnswers(playbook).filter((row) => String(row.value || '').trim());
  const answers = [
    ...parsed.filter((row) => row.action === 'attach' || row.attach),
    ...parsed.filter((row) => row.action !== 'attach' && !row.attach),
  ];
  const session = await (pageFactory || defaultPageFactory)({ headed, url, debugPort });
  if (session?.cdp) onBrowser?.({ cdp: session.cdp });
  else if (debugPort) onBrowser?.({ cdp: `http://127.0.0.1:${debugPort}` });
  const page = session.page;
  page.setDefaultTimeout?.(8000);
  let keepOpen = false;
  try {
    if (!submit || probe) await blockFormSubmit(page);
    if (!reusePage) {
      if (!pageFactory) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      else if (page.goto && url) await page.goto(url);
    }
    await ensureFormOpen(page);
    const filled = [];
    const unmatched = [];
    for (const answer of answers) {
      try {
        await fillAnswer(page, answer, chat);
        filled.push(answer.label);
        await pause(page, FILL_PACE.afterField);
        onProgress?.({
          turn: filled.length + unmatched.length,
          last_command: `${answer.action || 'fill'} ${answer.label}`,
          total: answers.length,
        });
      } catch (error) {
        const message = String(error?.message || error || '');
        if (!/Could not select /i.test(message)) throw error;
        unmatched.push(answer.label);
        onProgress?.({
          turn: filled.length + unmatched.length,
          last_command: `Could not match ${answer.label} — left for you`,
          total: answers.length,
        });
      }
    }
    if (probe) {
      await clickSubmit(page).catch(() => {});
      await pause(page, FILL_PACE.afterField);
      onProgress?.({ turn: filled.length + 1, last_command: 'submit application' });
      const remaining = await remainingRequiredOnPage(page);
      keepOpen = true;
      if (remaining.length) return { ok: false, confirmed: false, filled, unmatched, remaining };
      return { ok: true, confirmed: false, filled, unmatched, remaining: [], dryRun: true };
    }
    const remaining = await remainingRequiredOnPage(page);
    if (remaining.length) {
      keepOpen = true;
      return { ok: false, confirmed: false, filled, unmatched, remaining };
    }
    if (!submit) {
      keepOpen = true;
      return { ok: true, confirmed: false, filled, unmatched, dryRun: true };
    }
    await clickSubmit(page);
    onProgress?.({ turn: filled.length + 1, last_command: 'submit application' });
    const confirmed = await pageLooksConfirmed(page);
    keepOpen = !confirmed;
    return { ok: confirmed, confirmed, filled, unmatched };
  } catch (error) {
    keepOpen = true;
    throw error;
  } finally {
    if (keepOpen) rememberLiveSession(liveKey || url, session);
    else {
      forgetLiveSession(liveKey || url);
      await session.close?.();
    }
  }
}

async function defaultPageFactory({ headed, debugPort } = {}) {
  const { chromium } = await import('playwright');
  const port = headed ? await pickDebugPort(debugPort) : 0;
  const launch = (args) => withTimeout(chromium.launch({
    headless: !headed,
    slowMo: headed ? 40 : 0,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
    args,
  }), 15000, 'Headed Chrome did not start');
  const args = port ? [`--remote-debugging-port=${String(port)}`] : [];
  let browser;
  try {
    browser = await launch(args);
  } catch (error) {
    if (!args.length) throw error;
    browser = await launch([]);
  }
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  return {
    page,
    browser,
    pid: browser.process?.()?.pid,
    cdp: port ? `http://127.0.0.1:${port}` : '',
    close: () => browser.close(),
  };
}

export async function pickDebugPort(preferred) {
  const start = Number(preferred) || 0;
  if (!start) return 0;
  for (let offset = 0; offset < 20; offset += 1) {
    const port = start + offset;
    if (await portFree(port)) return port;
  }
  return 0;
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
      timer.unref?.();
    }),
  ]);
}

function portFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(true));
    });
  });
}

export async function connectHeadedBrowser(cdp, { allowConfirmation = false } = {}) {
  const endpoint = String(cdp || '').trim();
  if (!endpoint) return null;
  const { chromium } = await import('playwright');
  const browser = await Promise.race([
    chromium.connectOverCDP(endpoint),
    new Promise((_, reject) => setTimeout(() => reject(new Error('CDP connect timed out')), 4000)),
  ]);
  const usable = (item) => (allowConfirmation ? watchablePage(item) : usableFormPage(item));
  const pages = browser.contexts()
    .flatMap((context) => context.pages())
    .filter((item) => usable(item));
  const page = pages.find((item) => /greenhouse|job-boards|embed\/job|application|confirmation/i.test(item.url?.() || ''))
    || pages[0];
  if (!usable(page)) return null;
  return { page, browser, close: () => browser.close() };
}

async function blockFormSubmit(page) {
  const install = () => {
    document.addEventListener('submit', (event) => event.preventDefault(), true);
  };
  await page.addInitScript?.(install).catch(() => {});
  await page.evaluate?.(install).catch(() => {});
}

async function remainingRequiredOnPage(page) {
  if (!page?.ariaSnapshot) return [];
  const tree = await page.ariaSnapshot({ mode: 'ai' }).catch(() => '');
  return remainingRequired(tree).map((row) => ({
    label: row.label,
    field: fieldForLabel(row.label),
    options: row.options || [],
    required: true,
  }));
}

async function ensureFormOpen(page) {
  const first = visibleFirst(page.getByLabel?.(/first name/i));
  const visible = await first?.isVisible?.().catch(() => false);
  if (visible) return;
  const apply = page.getByRole?.('button', { name: /^(apply|apply for this job)$/i });
  if (apply) {
    await visibleFirst(apply).click().catch(async () => {
      await visibleFirst(page.getByRole?.('link', { name: /^(apply|apply for this job)$/i }))?.click?.().catch(() => {});
    });
  }
}

async function attachFile(page, filePath, label) {
  if (!usableResumePath(filePath)) {
    throw new Error(`Resume file not found: ${filePath}`);
  }
  const selectors = [
    'input#resume',
    'input[type="file"][id*="resume" i]',
    'input[type="file"][accept*="pdf"]',
    'input[type="file"][accept*="doc"]',
    'input[type="file"]',
  ];
  for (const sel of selectors) {
    const root = page.locator(sel);
    const present = await root.count?.().catch(() => 1) ?? 1;
    if (!present) continue;
    const input = root.first();
    try {
      await input.setInputFiles(filePath);
    } catch {
      continue;
    }
    const uploaded = await input.evaluate?.((el) => el.files?.[0]?.name || '').catch(() => '');
    if (uploaded || !input.evaluate) {
      await markAttached(page, path.basename(filePath));
      return;
    }
  }
  throw new Error(`Could not attach ${label || 'resume'} from ${filePath}`);
}

async function markAttached(page, filename) {
  if (!page.evaluate) return;
  await page.evaluate((name) => {
    const input = document.querySelector('#resume, input[type="file"]');
    const host = input?.closest('[role="group"]') || input?.parentElement;
    if (!host) return;
    let note = host.querySelector('[data-replay-file]');
    if (!note) {
      note = document.createElement('p');
      note.setAttribute('data-replay-file', '1');
      host.appendChild(note);
    }
    note.textContent = `Attached: ${name}`;
  }, filename).catch(() => {});
}

async function fillAnswer(page, answer, chat) {
  const action = answer.action || (answer.attach ? 'attach' : 'fill');
  if (action === 'attach') {
    await attachFile(page, answer.value, answer.label);
    return;
  }
  if (action === 'check') {
    await visibleFirst(page.getByRole('checkbox', { name: new RegExp(escapeRe(answer.label), 'i') })).check();
    return;
  }
  const comboName = new RegExp(`^${escapeRe(answer.label)}:?$`, 'i');
  const combos = page.getByRole('combobox', { name: comboName });
  const comboCount = await combos.count().catch(() => 0);
  if (action === 'select' || comboCount) {
    await selectCombobox(page, answer, chat, combos, comboCount);
    return;
  }
  await visibleFirst(page.getByLabel(answer.label)).fill(answer.value);
}

async function selectCombobox(page, answer, chat, combos, comboCount) {
  const native = page.getByLabel(answer.label);
  if (typeof native.evaluate === 'function') {
    const tag = await native.evaluate((el) => el.tagName).catch(() => '');
    if (tag === 'SELECT') {
      const picked = bestOptionText(
        await native.locator?.('option').allTextContents?.().catch(() => []) || [],
        answer.value,
      ) || answer.value;
      await native.selectOption({ label: picked }).catch(() => native.selectOption(picked));
      return;
    }
  }
  const total = comboCount || await combos.count().catch(() => 1);
  let lastOptions = [];
  for (let index = comboStartIndex({ label: answer.label, value: answer.value, count: total }); index < Math.max(total, 1); index += 1) {
    const combo = at(combos, index);
    if (total > 1 && await isPhoneCountry(combo) && !/^\+\d/.test(answer.value)) continue;
    await combo.click();
    await pause(page, FILL_PACE.afterComboClick);
    lastOptions = await openOptions(page, combo, answer.value, answer.label);
    const picked = bestOptionText(lastOptions, answer.value)
      || (chat ? await pickOption(chat, answer, lastOptions) : '');
    if (await clickNamedOption(page, picked || answer.value)) return;
    await page.keyboard?.press?.('Escape').catch(() => {});
  }
  throw new Error(`Could not select ${answer.label} (wanted ${answer.value}${lastOptions.length ? `; options ${lastOptions.join(' | ')}` : ''})`);
}

async function clickSubmit(page) {
  await visibleFirst(page.getByRole('button', { name: /submit application/i })).click();
}

async function pageLooksConfirmed(page) {
  const snapshot = async () => ({
    url: typeof page.url === 'function' ? page.url() : '',
    title: await page.title?.() || '',
    body: await page.content?.() || '',
  });
  if (isConfirmation(await snapshot())) return true;
  if (page.waitForURL) {
    try {
      await page.waitForURL(/confirmation|thank/i, { timeout: 5000 });
    } catch {
      // Greenhouse often stays on the same URL after submit
    }
  }
  return isConfirmation(await snapshot());
}

async function pickOption(chat, answer, options = []) {
  const reply = await chat({
    messages: [
      {
        role: 'user',
        content: [
          `Pick the best visible dropdown option for "${answer.label}" given answer "${answer.value}".`,
          options.length ? `Options: ${options.join(' | ')}` : '',
          'Reply with the option text only.',
        ].filter(Boolean).join(' '),
      },
    ],
  });
  return String(reply?.message?.content || '').trim();
}

async function openOptions(page, combo, wanted, label = '') {
  const typeahead = /location|city/i.test(label || '');
  if (!typeahead) {
    await page.keyboard?.press?.('ArrowDown').catch(() => {});
    const texts = await waitForOptions(page);
    if (/^select\s*-?\s*$/i.test(String(wanted || '').trim()) || !String(wanted || '').trim()) return texts;
    if (texts.length) return texts;
  }
  if (/^select\s*-?\s*$/i.test(String(wanted || '').trim()) || !String(wanted || '').trim()) {
    return waitForOptions(page);
  }
  for (const term of searchTerms(wanted, label)) {
    await combo.click?.().catch(() => {});
    await pause(page, FILL_PACE.afterComboClick);
    if (combo.fill) await combo.fill('').catch(() => {});
    if (combo.pressSequentially) await combo.pressSequentially(term, { delay: FILL_PACE.typeDelay }).catch(() => {});
    else await page.keyboard?.type?.(term, { delay: FILL_PACE.typeDelay }).catch(() => {});
    const texts = await waitForOptions(page, FILL_PACE.optionTimeout);
    if (texts.length) return texts;
  }
  return optionTexts(page);
}

async function waitForOptions(page, timeout = FILL_PACE.optionTimeout) {
  const started = Date.now();
  let texts = await optionTexts(page);
  while (!texts.length && Date.now() - started < timeout) {
    if (typeof page?.waitForTimeout !== 'function') break;
    if (!(await hasOpenList(page))) break;
    await pause(page, FILL_PACE.optionPoll);
    texts = await optionTexts(page);
  }
  return texts;
}

async function hasOpenList(page) {
  const box = page.getByRole?.('listbox');
  if (!box?.getByRole) return false;
  return (await box.count?.().catch(() => 0)) > 0;
}

async function pause(page, ms) {
  if (typeof page?.waitForTimeout === 'function') await page.waitForTimeout(ms);
}

async function clickNamedOption(page, wanted) {
  const text = String(wanted || '').trim();
  if (!text || /^select\s*-?\s*$/i.test(text)) return false;
  const loc = page.getByRole('option', { name: new RegExp(escapeRe(text), 'i') });
  if (await loc.count().catch(() => 0)) {
    await loc.first().click({ force: true });
    return true;
  }
  const inList = page.getByRole?.('listbox')?.getByText?.(text, { exact: true });
  if (inList && await inList.count?.().catch(() => 0)) {
    await inList.first().click({ force: true });
    return true;
  }
  return false;
}

async function optionTexts(page) {
  const seen = new Set();
  const texts = [];
  const add = (list) => {
    for (const row of list || []) {
      const text = String(row || '').trim();
      if (!text || text.length > 80 || seen.has(text)) continue;
      seen.add(text);
      texts.push(text);
    }
  };
  const listbox = page.getByRole?.('listbox');
  if (listbox && await listbox.count?.().catch(() => 0)) {
    const options = listbox.getByRole?.('option');
    if (options?.allTextContents) add(await options.allTextContents().catch(() => []));
    else add(await textsForRole(page, 'option'));
    if (texts.length) return texts;
  }
  add(await textsForRole(page, 'option'));
  if (!texts.length) add(await textsForRole(page, 'listitem'));
  return texts;
}

async function textsForRole(page, role) {
  const loc = page.getByRole(role);
  if (loc.allTextContents) {
    return (await loc.allTextContents().catch(() => []))
      .map((row) => String(row || '').trim())
      .filter(Boolean);
  }
  const count = await loc.count().catch(() => 0);
  const texts = [];
  for (let index = 0; index < Math.min(count, 80); index += 1) {
    const item = at(loc, index);
    const text = String(await item.innerText?.().catch(() => '') || '').trim();
    if (text) texts.push(text);
  }
  return texts;
}

async function isPhoneCountry(combo) {
  if (!combo?.evaluate) return false;
  return combo.evaluate((el) => {
    const group = el.closest('[role="group"]');
    const text = `${group?.getAttribute('aria-label') || ''} ${group?.textContent || ''}`;
    return /phone/i.test(text);
  }).catch(() => false);
}

function visibleFirst(locator) {
  if (!locator) return locator;
  const filtered = locator.filter ? locator.filter({ visible: true }) : locator;
  return filtered.first ? filtered.first() : filtered;
}

function at(locator, index) {
  if (locator?.nth) return locator.nth(index);
  return locator?.first ? locator.first() : locator;
}

function optionScore(option, want) {
  if (option === want) return 100;
  if (option.startsWith(want) || want.startsWith(option)) return 85;
  if (option.includes(want) || want.includes(option)) return 70;
  const synonyms = {
    male: 'man',
    man: 'male',
    female: 'woman',
    woman: 'female',
    heterosexual: 'straight',
    straight: 'heterosexual',
  };
  if (synonyms[want] && option.includes(synonyms[want])) return 80;
  if (want === 'no' && /^no\b/.test(option)) return 75;
  if (want === 'yes' && /^yes\b/.test(option)) return 75;
  return 0;
}

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[:*]/g, ' ').replace(/\s+/g, ' ').trim();
}

function escapeRe(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
