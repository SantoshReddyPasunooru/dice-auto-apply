import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { config } from '../config/index.js';
import { pageFromCli } from './applyJudge.js';
import { extractQuestions } from './formQuestions.js';
import { clearCrashedExitState } from './chromeProfileService.js';

// chrome-extension/tab-groups/ holds a working MV3 extension for grouping tabs by
// status -- confirmed live it loads and runs correctly via --load-extension, but ONLY
// against Playwright's bundled Chromium. Google's real, stable-channel Chrome binary
// (channel: 'chrome', used here for every real customer profile) silently refuses
// --load-extension outright -- confirmed with zero enterprise policies active on this
// machine (chrome://policy showed none), so it's a hardcoded stable-channel restriction,
// not something any launch flag can override. Not wired in here for that reason; see the
// chat history for the live verification and the options discussed.

export function openHeaded(url, { session, userDataDir, profileDirectory } = {}) {
  if (!url) {
    const error = new Error('Job link is required');
    error.status = 400;
    throw error;
  }
  const args = [];
  if (session) args.push(`-s=${session}`);
  if (userDataDir || profileDirectory) {
    if (!userDataDir || !profileDirectory) throw new Error('Both Chrome profile directory and user data directory are required');
    // Clears any "Crashed" exit flag left by an earlier unclean shutdown before this
    // profile opens again -- otherwise Chrome shows its own "Restore pages?" prompt, which
    // confirmed live can make the very next job opened in it fail with "Could not verify
    // the application form" (see clearCrashedExitState for the full story).
    clearCrashedExitState({ userDataDir, profileDirectory });
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'customer-chrome-'));
    const configPath = path.join(configDir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify({ browser: {
      browserName: 'chromium',
      userDataDir,
      launchOptions: { channel: 'chrome', args: [`--profile-directory=${profileDirectory}`] },
    } }));
    args.push(`--config=${configPath}`, `--profile=${userDataDir}`);
  }
  args.push('--headed', 'open', url);
  const result = spawnSync('playwright-cli', args, {
    cwd: config.projectRoot,
    encoding: 'utf8',
    timeout: 30000,
    killSignal: 'SIGKILL',
  });
  if (result.error || result.status !== 0 || /### Error|Error:/.test(result.stdout || '')) {
    const details = `${result.error?.message || ''} ${result.stderr || ''} ${result.stdout || ''}`;
    console.error('[Chrome launch]', details);
    throw new Error(/already in use|ProcessSingleton|SingletonLock/i.test(details)
      ? 'This customer Chrome session is already open. Close that customer automation window before retrying.'
      : 'Could not open customer Chrome. The launch failed or exceeded 30 seconds. See backend logs for details.');
  }
  return { ok: true, headed: true, url, session: session || '' };
}

export function closeHeadedSession({ session, run } = {}) {
  const name = String(session || '').trim();
  if (!name) return { ok: false, reason: 'no-session' };
  const exec = run || ((args) => {
    if (process.env.NODE_TEST_CONTEXT) return { status: 0, stdout: '', stderr: '' };
    return spawnSync('playwright-cli', args, {
      cwd: config.projectRoot,
      encoding: 'utf8',
      timeout: 8000,
    });
  });
  const closed = exec([`-s=${name}`, 'close']);
  const deleted = exec([`-s=${name}`, 'delete-data']);
  return { ok: true, session: name, closed, deleted };
}

export function parseTabList(output = '') {
  const tabs = [];
  for (const line of String(output || '').split('\n')) {
    const indexed = line.match(/\[(\d+)\](.*)$/);
    const dashed = indexed ? null : line.match(/^\s*-?\s*(\d+)\s*[:.)]\s*(.*)$/);
    const raw = indexed || dashed;
    if (!raw) continue;
    const index = Number(raw[1]);
    if (!Number.isFinite(index)) continue;
    const rest = String(raw[2] || '').trim();
    const url = rest.match(/\]\((https?:\/\/[^\s]+|about:blank)\)/i)?.[1] || rest.match(/https?:\/\/\S+|about:blank/i)?.[0] || '';
    const title = rest
      .replace(url, '')
      .replace(/\*|\[selected\]|\(selected\)/ig, '')
      .trim();
    const tab = { index, url, title, selected: /\*|\[selected\]|\(selected\)|\(current\)/i.test(line) };
    tab.blank = isBlankTab(tab);
    tabs.push(tab);
  }
  return tabs;
}

export function snapshotFormPage({ session, run, jobUrl } = {}) {
  const exec = cliRunner(session, run);
  let page = readCliPage(exec(['snapshot']));
  let switched = false;
  if (!(hasFormFields(page) && !isBlankPage(page))) {
    const tabs = parseTabList(String(exec(['tab-list']).stdout || ''));
    const candidates = tabs
      .filter((tab) => !tab.blank)
      .sort((left, right) => tabScore(right, jobUrl) - tabScore(left, jobUrl));
    for (const tab of candidates) {
      exec(['tab-select', String(tab.index)]);
      switched = true;
      page = readCliPage(exec(['snapshot']));
      if (hasFormFields(page) && !isBlankPage(page)) break;
    }
  }
  const after = parseTabList(String(exec(['tab-list']).stdout || ''));
  closeBlankTabs(exec, after);
  return { ...page, switched };
}

function cliRunner(session, run) {
  const exec = run || ((args) => {
    if (process.env.NODE_TEST_CONTEXT) return { status: 0, stdout: '', stderr: '' };
    return spawnSync('playwright-cli', args, {
      cwd: config.projectRoot,
      encoding: 'utf8',
      timeout: 8000,
    });
  });
  return (args) => exec(session ? [`-s=${session}`, ...args] : args);
}

function readCliPage(result) {
  const stdout = String(result?.stdout || '');
  const marked = stdout.match(/\[Snapshot\]\(([^)]+)\)/);
  let snapshot = stdout;
  if (marked) {
    const file = marked[1].startsWith('/') ? marked[1] : path.join(config.projectRoot, marked[1]);
    if (fs.existsSync(file)) snapshot = fs.readFileSync(file, 'utf8');
  }
  return { ...pageFromCli(stdout), snapshot, body: stdout };
}

function hasFormFields(page) {
  return extractQuestions(page?.snapshot || '').length > 0;
}

function isBlankPage(page) {
  return isBlankTab({ url: page?.url, title: page?.title });
}

function isBlankTab(tab = {}) {
  return /about:blank/i.test(String(tab.url || '')) || /^new tab$/i.test(String(tab.title || ''));
}

function tabScore(tab, jobUrl) {
  const url = String(tab.url || '');
  const wanted = String(jobUrl || '');
  if (wanted && url && url.replace(/\/$/, '') === wanted.replace(/\/$/, '')) return 3;
  if (wanted && url && wanted.length > 12 && url.includes(wanted.slice(0, Math.min(wanted.length, 48)))) return 2;
  if (/greenhouse|job-boards|careers|application|embed\/job|myworkdayjobs/i.test(url)) return 1;
  return 0;
}

function closeBlankTabs(exec, tabs) {
  const rows = tabs || [];
  if (!rows.some((tab) => !tab.blank)) return;
  for (const tab of rows.filter((row) => row.blank).sort((left, right) => right.index - left.index)) {
    exec(['tab-close', String(tab.index)]);
  }
}

export function pendingFileChooser(output = '') {
  return /\[File chooser\]/i.test(String(output));
}

export function fulfillRecordChooser({ session, resume, output, run } = {}) {
  if (!pendingFileChooser(output)) return { ok: false, reason: 'no-chooser' };
  if (!resume || !fs.existsSync(resume)) return { ok: false, reason: 'no-resume' };
  const args = [];
  if (session) args.push(`-s=${session}`);
  args.push('upload', resume);
  if (run) return { ok: true, ...run(args) };
  return { ok: true, args };
}

export function recordUploadSource(resume) {
  return `async (page) => {
  const resume = ${JSON.stringify(resume)};
  page.on('filechooser', async (chooser) => {
    try { await chooser.setFiles(resume); } catch {}
  });
  const input = page.locator('input#resume, input[type="file"][accept*="pdf"], input[type="file"]').first();
  if (await input.count()) {
    await input.setInputFiles(resume);
    await page.evaluate((name) => {
      const el = document.querySelector('#resume, input[type="file"]');
      const host = el?.closest('[role="group"]') || el?.parentElement;
      if (!host) return;
      let note = host.querySelector('[data-replay-file]');
      if (!note) {
        note = document.createElement('p');
        note.setAttribute('data-replay-file', '1');
        host.appendChild(note);
      }
      note.textContent = 'Attached: ' + name;
    }, resume.split(/[\\\\/]/).pop());
  }
}`;
}

export function chooseResumeScript() {
  return `try
  POSIX path of (choose file with prompt "Choose resume or CV" without invisibles)
on error
  return ""
end try`;
}

export function chooseResumeFile({ execFile = execFileSync } = {}) {
  try {
    return String(execFile('osascript', ['-e', chooseResumeScript()], {
      encoding: 'utf8',
      timeout: 300000,
    }) || '').trim().replace(/^file:\/\//, '');
  } catch {
    return '';
  }
}

export function pickRecordFile({
  session,
  pending = false,
  resume,
  chooseFile = chooseResumeFile,
  run,
  arm = armRecordUploads,
} = {}) {
  const picked = resume || chooseFile();
  if (!picked || !fs.existsSync(picked)) return { ok: false, reason: 'cancelled' };
  if (pending) {
    const args = [];
    if (session) args.push(`-s=${session}`);
    args.push('upload', picked);
    const result = run ? run(args) : { args };
    return {
      ok: true,
      resume: picked,
      filename: path.basename(picked),
      ...result,
    };
  }
  const attached = arm({ session, resume: picked });
  return {
    ok: Boolean(attached?.ok),
    resume: picked,
    filename: path.basename(picked),
    ...attached,
  };
}

export function armRecordUploads({ session, resume } = {}) {
  if (!resume || !fs.existsSync(resume)) return { ok: false };
  const script = path.join(os.tmpdir(), `dice-record-upload-${Date.now()}.js`);
  fs.writeFileSync(script, `export default ${recordUploadSource(resume)}`);
  const args = [];
  if (session) args.push(`-s=${session}`);
  args.push('run-code', `--filename=${script}`);
  const child = spawn('playwright-cli', args, {
    cwd: config.projectRoot,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  child.on('error', (error) => {
    console.error(`playwright-cli record upload failed: ${error.message}`);
  });
  return { ok: true, session: session || '', pid: child.pid };
}
