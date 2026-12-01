import {beginTiming} from './applicationPerformance.js';
import { withBrowserSync } from './browserOwnership.js';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config } from '../config/index.js';
import { remainingRequired, valuesByLabel } from './formQuestions.js';

const SKIP = /^(open the url|scroll|submit|enter manually|dropbox|google drive|toggle flyout|clear selections|autofill my application)\b/i;

// Labels matching this pattern are typeahead autocomplete fields (not plain React Selects).
const AUTOCOMPLETE_RE = /\b(location|city)\b/i;

export function parsePlaybookAnswers(playbook) {
  return String(playbook || '').split('\n').flatMap((line) => {
    const raw = line.trim();
    if (!raw || raw.startsWith('#') || /^\d+\./.test(raw) || SKIP.test(raw)) return [];
    const match = raw.match(/^(.+?)\s+-\s+(fill|select|check|uncheck|attach|click)\s+-\s*(.*)$/i)
      || raw.match(/^(.+?)\s+-\s+(.+)$/i);
    if (!match) return [];
    const label = match[1].replace(/\*+$/g, '').replace(/:$/, '').trim();
    if (!label || SKIP.test(label)) return [];
    const actionWord = /^(fill|select|check|uncheck|attach|click)$/i.test(match[2] || '') ? match[2] : '';
    const value = (actionWord ? match[3] : match[2] || '').trim();
    if (!value) return [];
    if (/\{\{(?:hitl|profile\.[a-z0-9_]+)\}\}/i.test(value)) return [];
    const attach = /attach/i.test(actionWord) || /\battach\s+-\s+/i.test(raw);
    const action = attach
      ? 'attach'
      : /select/i.test(actionWord)
        ? 'select'
        : /^uncheck$/i.test(actionWord) ? 'uncheck'
        : /^check$/i.test(actionWord)
          ? 'check'
          : 'fill';
    return [{ label, value, attach, action }];
  });
}

export function emptyPlaybookFields(playbook) {
  return String(playbook || '').split('\n').flatMap((line) => {
    const raw = line.trim();
    if (!raw || raw.startsWith('#') || /^\d+\./.test(raw) || SKIP.test(raw)) return [];
    const match = raw.match(/^(.+?)\s+-\s+(fill|select|check|uncheck|attach|click)\s+-\s*(.*)$/i);
    if (!match) return [];
    const label = match[1].replace(/\*+$/g, '').replace(/:$/, '').trim();
    const action = match[2].toLowerCase();
    const value = String(match[3] || '').trim();
    if (!label || SKIP.test(label) || /resume|cv/i.test(label)) return [];
    if (action === 'click' || action === 'attach') return [];
    if (value && !/\{\{(?:hitl|profile\.[a-z0-9_]+)\}\}/i.test(value)) return [];
    return [{ label, action, value: '' }];
  });
}

export function probeSubmit({ session, run = runCli }) {
  const tree = waitForForm(run, session);
  const submit = findControl(tree, 'Submit application', 'button')
    || findControl(tree, 'Submit', 'button');
  if (submit) {
    // Confirmed live (Hearst/Greenhouse): a real application got submitted for real by
    // this "safe" probe click, meaning the only guard here used to be
    // preventDefault() on the DOM 'submit' event -- which does nothing on a modern
    // React-driven job board whose Submit button's onClick calls fetch()/XHR directly,
    // with no native <form> submission ever happening for that listener to catch. The
    // one thing every one of these mechanisms has in common, regardless of which the
    // site actually uses underneath, is a real HTTP request leaving the page -- so this
    // now blocks that directly, at the network layer, for the life of the click. Client-
    // side validation (red error text, [invalid] attributes, HTML5 required markers) is
    // the whole reason this click happens at all, and that renders before any request is
    // even attempted on every site seen so far, so blocking the request doesn't lose it.
    // Both guards stay installed together (belt and suspenders): neither one alone has
    // proven sufficient on every ATS.
    run(withSession(session, ['eval', `() => {
      window.companyApplySubmitProbe?.abort();
      window.companyApplySubmitProbe = new AbortController();
      document.addEventListener('submit', event => event.preventDefault(), {
        capture: true, signal: window.companyApplySubmitProbe.signal,
      });
    }`]));
    run(withSession(session, ['run-code', `async page => {
      await page.unroute('**/*').catch(() => {});
      await page.route('**/*', (route) => {
        const method = route.request().method();
        if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') { route.continue(); return; }
        // Confirmed live (Ashby): reCAPTCHA's own client-side verification call is a
        // non-GET request too, fired around the same moment as a Submit click -- blocking
        // it the same as a real submission surfaces a native "Cannot contact reCAPTCHA.
        // Check your connection and try again." alert on the page, which has nothing to
        // do with the application endpoint this guard exists to protect. These hosts are
        // a third-party verification service, never the site's own submission target, so
        // letting them through can't reopen the hole this guard closes.
        if (/(^|\\.)google\\.com$|(^|\\.)gstatic\\.com$|(^|\\.)recaptcha\\.net$/i.test(new URL(route.request().url()).hostname)) { route.continue(); return; }
        route.abort('failed');
      });
    }`]));
    try {
      run(withSession(session, ['click', submit.ref]));
    } finally {
      // Single call, not two -- each run() independently competes for the per-session
      // lock against the background screenshot poller, which ticks every ~10s for the
      // run's whole life including the human's CAPTCHA-solve window. Splitting the abort
      // and the unroute across two separate lock acquisitions meant that when the FIRST
      // call lost that race and threw BROWSER_BUSY, the second one -- the only thing that
      // actually removes the network block -- never ran. Confirmed live: the block then
      // stayed on the page indefinitely and silently ate the real Submit click once the
      // admin solved the captcha, reproducing Lever's own "There was an error verifying
      // your application" banner on a genuine final submission.
      run(withSession(session, ['run-code', `async page => {
        await page.evaluate(() => window.companyApplySubmitProbe?.abort()).catch(() => {});
        await page.unroute('**/*').catch(() => {});
      }`]));
    }
  }
  const snapshot = readSnapshot(run, session);
  return {
    ok: true,
    snapshot,
    remaining: remainingRequired(snapshot),
  };
}

export function scanEmptyRequiredFields(run, session) {
  const { remaining, snapshot } = probeSubmit({ session, run });
  const required = remaining.map((r) => r.label);
  console.log(`[scan] session=${session} required-empty=[${required.join(', ')}] snapshot-length=${String(snapshot || '').length}`);
  return {
    required,
    all: remaining, // each item: { label, role, required, options }
    snapshot,       // reuse in retry fills so viewport scroll doesn't hide controls
  };
}

// tree: pre-captured snapshot string; when provided, skips waitForForm (used by
// retry passes after probeSubmit has scrolled the form and the live viewport is stale).
//
// All matched fields are filled in ONE playwright-cli `run-code` process instead of one
// (or several) CLI processes PER FIELD. Each CLI invocation costs ~1s just to start Node
// and load Playwright before it does anything -- a 20-30 field form used to mean 100+
// separate process launches (4+ for every dropdown: open, type, arrow-down, enter), which
// is where almost all the wall-clock time actually went, not the browser or the LLM.
// Matching WHICH control to fill still happens in Node against the already-fetched ARIA
// snapshot (findControl, unchanged) -- only HOW the fill is carried out changed, from CLI
// ref-clicks to real Playwright locators (getByRole/name) executed inside one script.
export function fillFromPlaybook({ session, playbook, run = runCli, tree: preTree = null }) {
  const answers = parsePlaybookAnswers(playbook).filter((row) => row.value);
  if (!answers.length) return { ok: true, filled: [], skipped: [], session: session || '' };

  const tree = preTree || waitForForm(run, session);
  const currentValues = valuesByLabel(tree);

  const jobs = [];
  const skipped = [];
  for (const answer of answers) {
    if (answer.attach) {
      const attach = findAttachButton(tree);
      if (!attach) { skipped.push(`${answer.label}(no-attach-btn)`); continue; }
      // Confirmed live (Jobgether, on Lever): re-clicking an attach button that already
      // succeeded -- its own accessible name updates to include the uploaded file's name
      // plus "Success!" once Lever confirms it -- can open a SECOND, unrelated "replace
      // this file" chooser instead of a no-op, and that second chooser not getting the
      // same careful handling the first one's click gets (see the pendingUploads loop
      // below) is exactly what left a stuck, unresolved file-chooser modal dangling on the
      // page afterward -- confirmed live, it then blocked every later command with
      // "does not handle the modal state" even on an otherwise-healthy tab. The matched
      // button's name already carries proof of a prior success baked right into Lever's
      // own markup (the uploaded file's own name), so check for it and skip re-clicking --
      // the same "already correct, don't touch it again" treatment every other field type
      // already gets below.
      const attachedFile = path.basename(String(answer.value || '')).toLowerCase();
      if (attachedFile && attach.name.toLowerCase().includes(attachedFile)) {
        skipped.push(`${answer.label}(already-attached)`);
        continue;
      }
      jobs.push({ label: answer.label, value: answer.value, kind: 'attach', role: attach.role, name: attach.name });
      continue;
    }
    // Skip fields whose current value already matches what we want — avoid re-opening
    // correctly filled dropdowns on retry passes. But do NOT skip when the current value
    // is a wrong default (e.g. Airbnb pre-selects "American Indian" for Race): in that
    // case the values differ and we must overwrite. (The script re-checks this live too,
    // in case an earlier field in this same batch just populated this one.)
    const currentVal = currentValues[answer.label]
      || currentValues[answer.label.replace(/\*+$/g, '').replace(/:$/, '').trim()]
      || '';
    if (currentVal) {
      const have = currentVal.toLowerCase().trim();
      const want = String(answer.value || '').toLowerCase().trim();
      if (have === want) {
        skipped.push(`${answer.label}(already-filled)`);
        continue;
      }
    }
    const control = findControl(tree, answer.label);
    if (!control) { skipped.push(`${answer.label}(no-control)`); continue; }
    jobs.push({
      label: answer.label,
      value: answer.value,
      kind: control.role === 'checkbox' ? 'checkbox' : control.role === 'combobox' ? 'combobox' : 'text',
      action: answer.action,
      role: control.role,
      name: control.name,
      autocomplete: AUTOCOMPLETE_RE.test(normalize(control.name)),
    });
  }

  if (!jobs.length) {
    console.log(`[fill] session=${session} filled=[] skipped=[${skipped.join(', ')}]`);
    return { ok: true, filled: [], skipped, session: session || '' };
  }

  // One call now does the work of what used to be many -- its own sleeps (combobox opens,
  // autocomplete debounce) add up across every field in the batch, so it needs a much
  // longer budget than a single click/fill ever did.
  const response = run(withSession(session, ['run-code', buildBatchFillScript(jobs)]), { timeoutMs: 90000 });
  const report = parseRunCodeResult(response);
  const failed = new Set(report?.failed || []);

  // Attach jobs only clicked "Attach" inside the script (see buildBatchFillScript for
  // why) -- finish each one here with the CLI's own `upload` command, which clears its
  // pending-chooser bookkeeping correctly, instead of handling the chooser from inside
  // the script itself.
  //
  // Confirmed live (Coinbase/Greenhouse): one visible click on the Attach wrapper can
  // still queue a SECOND native file-chooser underneath it (its own click handler also
  // triggers a hidden file input), so a single `upload` call clears the first chooser
  // but leaves a second one pending -- which then breaks every later `snapshot` call
  // with "does not handle the modal state" even though the resume itself attached fine.
  // Keep calling `upload` with the same file until the CLI reports nothing left to
  // clear ("can only be used when there is related modal state present").
  for (const { label, value } of report?.pendingUploads || []) {
    let failedThis = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let result;
      try {
        result = run(withSession(session, ['upload', value]), { timeoutMs: 15000 });
      } catch (error) {
        failedThis = true;
        break;
      }
      if (/can only be used when there is related modal state present/.test(String(result?.stdout || ''))) break;
    }
    if (failedThis) { failed.add(label); continue; }
    // Some ATS sites show a brief "processing your resume" placeholder while they parse
    // the file server-side (confirmed live: the form briefly shrinks to near-nothing)
    // before restoring the real form -- wait for real controls to actually be back.
    let tree = waitForForm(run, session);
    // Confirmed live (Jobgether, on Lever): the control's own accessible name is this
    // ATS's only visible proof an upload actually landed -- it echoes the uploaded file's
    // name back once confirmed -- and that confirmation can lag noticeably behind the
    // upload call above returning, behind whatever OTHER controls are already on the page
    // (which is all the waitForForm call above ever checks for, so it was satisfied
    // immediately by fields this upload never touched at all). A caller deciding whether
    // this same attach control still needs clicking (see the "already-attached" skip
    // above) needs to see the real post-upload name, not a stale pre-upload one -- without
    // this, a second pass landing here before Lever's own confirmation renders repeats the
    // click on a control that LOOKS like it still needs one, opening a second, unrelated
    // file-chooser that nothing here is watching for, left stuck on the page afterward.
    const uploadedFile = path.basename(String(value || '')).toLowerCase();
    for (let attempt = 0; uploadedFile && attempt < 6; attempt += 1) {
      if (findAttachButton(tree)?.name?.toLowerCase().includes(uploadedFile)) break;
      sleep(600);
      tree = waitForForm(run, session);
    }
  }

  const filled = jobs.filter((job) => !failed.has(job.label)).map((job) => job.label);
  for (const label of failed) skipped.push(`${label}(batch-fill-failed)`);

  console.log(`[fill] session=${session} filled=[${filled.join(', ')}] skipped=[${skipped.join(', ')}]`);
  return { ok: true, filled, skipped, session: session || '' };
}

function parseRunCodeResult(response) {
  try {
    const raw = String(response?.stdout || '');
    const section = raw.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1];
    return section ? JSON.parse(section) : null;
  } catch {
    return null;
  }
}

// Builds one `run-code` script that fills every matched field via real Playwright
// locators (getByRole + exact accessible name, the same name findControl already
// matched against the ARIA snapshot) instead of per-field CLI subcommands. Locators
// re-resolve against the live DOM at the moment each action runs, so this stays
// resilient to a prior field's fill revealing or shifting later fields, same as today.
function buildBatchFillScript(jobs) {
  const payload = JSON.stringify(jobs);
  return `async page => {
    const jobs = ${payload};
    const failed = [];
    const pendingUploads = [];
    for (const job of jobs) {
      try {
        if (job.kind === 'attach') {
          // Some forms render two controls with the same matched name (one real/visible,
          // one a non-interactive duplicate) -- pick whichever one is actually visible
          // instead of blindly taking .first(), which could land on the wrong one. The
          // role/name themselves come from findAttachButton's match (Node side), not a
          // hardcoded "Attach" button -- this same path now also covers "Choose a File"
          // links, "Upload resume" buttons, etc.
          //
          // page.getByRole only ever searches the MAIN frame -- confirmed live (Nimble Way,
          // a Comeet-powered apply widget): findAttachButton can still match "Attach Resume"
          // because the CLI's own snapshot is built from the browser's full composed
          // accessibility tree, which DOES reach into cross-origin iframes, but a plain
          // page.getByRole() then finds zero matches and the click silently times out --
          // reported as a normal "couldn't fill this field" failure, not a crash, so it was
          // easy to miss. Any iframe-embedded ATS widget (Comeet, and others like it) hits
          // this same gap. Search every frame on the page, not just the main one.
          let target = null;
          for (const frame of page.frames()) {
            const buttons = frame.getByRole(job.role || 'button', { name: job.name, exact: true });
            const count = await buttons.count().catch(() => 0);
            for (let i = 0; i < count; i++) {
              if (await buttons.nth(i).isVisible().catch(() => false)) { target = buttons.nth(i); break; }
            }
            if (target) break;
          }
          if (!target) { failed.push(job.label); continue; }
          // Confirmed live (Clera/Ashby): some ATS platforms expose the raw native
          // <input type="file"> itself as the matched "button" -- clicking it directly
          // then hangs/times out, because a styled dropzone overlay sitting visually on
          // top of it intercepts the pointer event (the input itself is real but
          // click-blocked). A real file input never needs a click-then-chooser dance at
          // all: setInputFiles() sets it directly, through a different CDP path entirely
          // that never fires a 'filechooser' event, so none of playwright-cli's "pending
          // modal" bookkeeping gets involved (confirmed live: no stuck modal state after).
          const isFileInput = await target.evaluate((el) => el.tagName === 'INPUT' && el.getAttribute('type') === 'file').catch(() => false);
          if (isFileInput) {
            await target.setInputFiles(job.value, { timeout: 5000 });
            continue;
          }
          // Click only -- do NOT handle the resulting file chooser with page.setFiles()
          // here. Confirmed live: calling it directly from inside a run-code script sets
          // the file at the browser level but leaves playwright-cli's OWN "pending modal"
          // bookkeeping stuck, which then blocks every later command on this page ("does
          // not handle the modal state") even though the click itself worked fine. The
          // CLI's own upload command (issued separately, after this script returns)
          // clears that bookkeeping correctly -- confirmed live the same way.
          await target.click({ timeout: 5000 });
          pendingUploads.push({ label: job.label, value: job.value });
          continue;
        }
        if (job.kind === 'checkbox') {
          const locator = page.getByRole('checkbox', { name: job.name, exact: true }).first();
          const unchecked = job.action === 'uncheck' || /^(no|false|unchecked)$/i.test(job.value);
          if (unchecked) await locator.uncheck({ timeout: 5000 });
          else await locator.check({ timeout: 5000 });
          continue;
        }
        if (job.kind === 'combobox') {
          const locator = page.getByRole('combobox', { name: job.name, exact: true }).first();
          // A combobox's own inputValue() is whatever FILTER TEXT happens to be typed
          // into it, not what's actually selected -- once a bad guess gets typed in
          // once (no matching option, menu shows "No options"), that stale text can
          // sit in the input forever, and comparing against it here would make a
          // field that was NEVER validly selected look "already correct" on every
          // later pass -- it would never be retried again, not even with a better,
          // freshly re-proposed answer. Check the rendered selected-value display
          // text instead (the part next to the field's own label), which only ever
          // reflects a real confirmed choice.
          const selectedText = async () => {
            const handle = await locator.elementHandle({ timeout: 1000 }).catch(() => null);
            if (!handle) return '';
            return page.evaluate((el) => {
              let w = el;
              for (let i = 0; i < 6 && w; i++) {
                const cls = (w.className || '').toString();
                if (cls.includes('value-container') || cls.includes('ValueContainer')) return (w.innerText || '').trim();
                w = w.parentElement;
              }
              return '';
            }, handle).catch(() => '');
          };
          const current = await selectedText();
          if (current && current.toLowerCase() === String(job.value).trim().toLowerCase()) continue;
          // 20ms/key was too fast for some of these sites' React state updates to
          // register each keystroke -- the typed text never actually reached the
          // input. 150ms/key reliably registers every character; verified live.
          const TYPE_DELAY = 150;
          // Finds the option whose own visible text matches job.value -- exact first,
          // then (since a saved/proposed answer's exact wording often differs from
          // this specific job's option text, e.g. "not a veteran" vs "I am not a
          // protected veteran") the option with the best whole-word overlap, so a
          // close answer still lands on a real choice instead of leaving the field
          // blank. Plain text/word comparison, not a selector -- avoids every regex-
          // escaping pitfall for values containing parentheses, periods, etc., and
          // these widgets often skip proper ARIA roles on their options anyway.
          const tokenize = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
          const findOptionByText = async (wanted) => {
            const want = String(wanted).trim().toLowerCase();
            const byRole = page.getByRole('option', { name: wanted, exact: true }).first();
            if (await byRole.count().catch(() => 0)) return byRole;
            const candidates = page.locator('[class*="option" i]');
            const n = await candidates.count().catch(() => 0);
            const texts = [];
            for (let i = 0; i < n; i++) {
              const text = (await candidates.nth(i).innerText().catch(() => '')).trim();
              texts.push(text);
              if (text.toLowerCase() === want) return candidates.nth(i);
            }
            const wantTokens = tokenize(want);
            let bestIndex = -1;
            let bestScore = 0;
            for (let i = 0; i < texts.length; i++) {
              const optTokens = tokenize(texts[i]);
              if (!optTokens.length || !wantTokens.length) continue;
              const smaller = wantTokens.length <= optTokens.length ? wantTokens : optTokens;
              const larger = wantTokens.length <= optTokens.length ? optTokens : wantTokens;
              if (smaller.every((t) => larger.includes(t))) {
                const score = smaller.length;
                if (score > bestScore) { bestScore = score; bestIndex = i; }
              }
            }
            return bestIndex >= 0 ? candidates.nth(bestIndex) : null;
          };
          if (job.autocomplete) {
            // Typeahead autocomplete (e.g. Location / City): the matching option is
            // generated dynamically from what's typed (often via a debounced API call),
            // so there's no pre-existing option to click -- type, wait for a suggestion
            // to render, then confirm with ArrowDown+Enter. Every key goes through
            // locator.press, not the page, so it re-focuses THIS field first -- it can
            // never land on whatever a previous field's dropdown left focused.
            await locator.click({ timeout: 5000 });
            await page.waitForTimeout(500);
            await locator.pressSequentially(job.value, { delay: TYPE_DELAY });
            await page.waitForTimeout(2000);
            const hasSuggestion = await page.evaluate(() => {
              const menu = document.querySelector('[class*="menu-list" i], [class*="MenuList" i]');
              const text = (menu?.innerText || '').trim().toLowerCase();
              return text.length > 0 && text !== 'no options';
            });
            if (!hasSuggestion) { failed.push(job.label); continue; }
            await locator.press('ArrowDown');
            await page.waitForTimeout(800);
            await locator.press('Enter');
          } else {
            // React Select with a fixed option set (Gender, Country, Veteran status,
            // etc.): some of these sites don't move the highlighted/focused option to
            // match what's typed -- it stays on whatever was last selected regardless,
            // so ArrowDown+Enter can confirm a completely different, unrelated option
            // than the one just typed (confirmed live: typing "Male" into Gender still
            // highlighted "Female" because that was the previous selection, and Enter
            // picked that). Click the option whose own text exactly matches the value
            // instead -- unambiguous regardless of what the widget keeps highlighted.
            // Check the FULL, untyped option list first -- small fixed lists (Gender,
            // Veteran status, Race, etc.) already show every choice as soon as the menu
            // opens, and typing before searching risks the widget filtering those exact
            // same options away (confirmed live: typing the full value into Veteran
            // Status left no visible match, even though the right option was right
            // there before typing). Only type, and re-search, when nothing matched --
            // that's the large/virtualized list case (e.g. Country) where the wanted
            // option doesn't exist in the DOM until typed.
            // "Toggle flyout" is a real toggle -- if a prior attempt (e.g. this same
            // field's own probe during gap-answer proposal) left the menu open, clicking
            // it again CLOSES it instead of opening it. Escape first guarantees a closed
            // baseline so the click below always opens it.
            await page.keyboard.press('Escape').catch(() => {});
            await page.waitForTimeout(200);
            const toggle = locator.locator('xpath=following::button[@aria-label="Toggle flyout"][1]');
            if (await toggle.count().then((n) => n > 0).catch(() => false)) await toggle.first().click({ timeout: 5000 });
            else await locator.click({ timeout: 5000 });
            await page.waitForTimeout(500);
            let option = await findOptionByText(job.value);
            if (!option) {
              await locator.pressSequentially(job.value, { delay: TYPE_DELAY });
              await page.waitForTimeout(500);
              option = await findOptionByText(job.value);
            }
            if (!option) { failed.push(job.label); continue; }
            await option.click({ timeout: 5000 });
          }
          continue;
        }
        const locator = page.getByRole(job.role, { name: job.name, exact: true }).first();
        const current = await locator.inputValue({ timeout: 1000 }).catch(() => '');
        if (current && current.trim().toLowerCase() === String(job.value).trim().toLowerCase()) continue;
        await locator.fill(job.value, { timeout: 5000 });
      } catch (error) {
        failed.push(job.label);
      }
    }
    return { failed, pendingUploads };
  }`;
}

// Scan the ENTIRE document (not viewport-limited) for "This field is required." validation
// messages, returning {label, type, options}[] for every still-empty required field.
// Works regardless of scroll position — call after probeSubmit has triggered validation.
export function scanDomRequiredFields(run, session) {
  /* eslint-disable no-template-curly-in-string */
  const JS = `() => {
    const errEls = Array.from(document.querySelectorAll('*'))
      .filter(e => e.children.length === 0 && (e.innerText || '').trim().toLowerCase() === 'this field is required.');
    const seen = new Set();
    const out = [];
    for (const errEl of errEls) {
      let w = errEl.parentElement;
      for (let i = 0; i < 8 && w; i++) {
        if (w.querySelector('label,[class*="label"],legend')) break;
        w = w.parentElement;
      }
      if (!w) continue;
      const lbl = w.querySelector('label,[class*="label"],legend');
      const q = (lbl ? lbl.innerText.split('\\n')[0] : '').trim().replace(/[*:]+$/, '');
      if (!q || q.length < 2 || seen.has(q)) continue;
      seen.add(q);
      const isR = !!w.querySelector('[class*="react-select__control"],[class*="Select__control"]');
      const nS = !isR && w.querySelector('select');
      const tI = w.querySelector('input[type=text],input[type=email],input[type=url],textarea');
      const tp = isR ? 'react-select' : nS ? 'native-select' : tI ? (tI.tagName === 'TEXTAREA' ? 'textarea' : 'text') : 'unknown';
      const opts = nS ? Array.from(nS.options).map(o => o.text.trim()).filter(Boolean) : [];
      out.push({ label: q, type: tp, options: opts });
    }
    return out;
  }`;
  /* eslint-enable no-template-curly-in-string */
  const result = run(withSession(session, ['eval', JS]));
  try {
    const raw = String(result.stdout || '').trim();
    // playwright-cli wraps eval output in page-status headers; extract the JSON array.
    const match = raw.match(/(\[[\s\S]*\])/);
    return match ? JSON.parse(match[0]) : [];
  } catch {
    return [];
  }
}

// React Select menus render their real option text only once opened -- a static
// snapshot/DOM scan of a closed dropdown can't see them, so the LLM gap-fill prompt was
// asking for an answer to a multiple-choice question without ever being shown the choices,
// and would write its own free-text sentence instead of picking one (confirmed live: a
// long paraphrased sentence typed into "Which of the following best describes how you use
// AI tools today?" instead of one of its five actual options). This opens the field,
// reads whatever options are shown, and if that's empty (some sites only render once you
// type a single character), types one neutral probe letter to reveal them -- then closes
// the menu via Escape without selecting anything, leaving the field exactly as it was.
export function probeComboboxOptions(run, session, label) {
  const script = `async page => {
    const locator = page.getByRole('combobox', { name: ${JSON.stringify(label)}, exact: true }).first();
    if (!(await locator.count().catch(() => 0))) return { options: [] };
    // "Toggle flyout" is a real toggle -- if a prior fill attempt left this menu open,
    // clicking it again CLOSES it instead of opening it. Escape first guarantees a closed
    // baseline (a no-op if it was already closed) so the click below always opens it.
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(200);
    const toggle = locator.locator('xpath=following::button[@aria-label="Toggle flyout"][1]');
    if (await toggle.count().then((n) => n > 0).catch(() => false)) await toggle.first().click({ timeout: 5000 }).catch(() => {});
    else await locator.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
    const readOptions = () => page.evaluate(() => {
      const menu = document.querySelector('[class*="menu-list" i], [class*="MenuList" i]');
      if (!menu) return [];
      return Array.from(menu.children).map((c) => (c.innerText || '').trim()).filter(Boolean);
    });
    const isEmpty = (list) => !list.length || (list.length === 1 && list[0].toLowerCase() === 'no options');
    let options = await readOptions();
    if (isEmpty(options)) {
      await locator.pressSequentially('e', { delay: 100 }).catch(() => {});
      await page.waitForTimeout(500);
      options = await readOptions();
    }
    await page.keyboard.press('Escape').catch(() => {});
    return { options: isEmpty(options) ? [] : options };
  }`;
  try {
    const response = run(withSession(session, ['run-code', script]), { timeoutMs: 10000 });
    const section = String(response?.stdout || '').match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1];
    return (section ? JSON.parse(section) : { options: [] }).options || [];
  } catch {
    return [];
  }
}

export function runCli(args, { timeoutMs = 20000, observation = false } = {}) {
  const session = args.find(arg => arg.startsWith('-s='))?.slice(3);
  const finishTiming=beginTiming('browser.cli');
  const result = withBrowserSync(session, () => spawnSync('playwright-cli', args, {
    cwd: config.projectRoot,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    killSignal: 'SIGKILL',
  }), {waitMs:observation ? 0 : 8000});
  finishTiming(result.error || result.status!==0?'failed':'ok');
  if (result.error) {
    throw new Error(result.error.code === 'ETIMEDOUT'
      ? 'Browser command timed out after 20 seconds. Check Chrome and its assigned profile before retrying.'
      : `Browser command failed: ${result.error.message}`);
  }
  return {
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    status: result.status,
  };
}

export function waitForForm(run, session) {
  let tree = readSnapshot(run, session);
  for (let attempt = 0; attempt < 8 && !/(?:textbox|combobox|checkbox) /.test(tree); attempt += 1) {
    sleep(400);
    tree = readSnapshot(run, session);
  }
  return tree;
}

function readSnapshot(run, session) {
  const result = run(withSession(session, ['snapshot']));
  const marked = String(result.stdout || '').match(/\[Snapshot\]\(([^)]+)\)/);
  if (marked) {
    const file = pathFromSnapshot(marked[1]);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  }
  return result.stdout || '';
}

function pathFromSnapshot(value) {
  return value.startsWith('/') ? value : `${config.projectRoot}/${value}`;
}

function findControl(tree, label, role) {
  const wanted = normalize(label);
  // Allow any ARIA attributes ([invalid], [active], [expanded], [cursor=pointer], etc.)
  // between the element name and the [ref=] — e.g. combobox "Name" [invalid] [ref=e5].
  const controls = [...String(tree || '').matchAll(/(textbox|combobox|checkbox|button|searchbox) "([^"]*)"[^\n]*\[ref=([^\]]+)\]/g)]
    .map((match) => ({ role: match[1], name: match[2], ref: match[3] }));
  const candidates = controls.filter((item) => !role || item.role === role);
  const exact = candidates.filter((item) => normalize(item.name) === wanted);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null; // Repeated employment/education fields need explicit scope.
  const fuzzy = candidates.filter((item) => {
    const name = normalize(item.name);
    return name && wanted && (name.includes(wanted) || wanted.includes(name));
  });
  return fuzzy.length === 1 ? fuzzy[0] : null;
}

// Several Greenhouse forms render the resume upload widget with TWO buttons both
// literally named "Attach" (confirmed live: one marked [cursor=pointer] -- the real,
// visible, clickable one -- the other a non-interactive duplicate in the same markup).
// findControl's normal ambiguity rule (reject when a label matches more than once) exists
// to protect regular form fields with genuinely repeated labels (e.g. two "Start Date"
// fields for two jobs) from a wrong guess; it's too cautious here, where the two matches
// are different representations of the SAME one control, not two different real fields.
// Prefer whichever candidate is marked interactive; only fall back to the first when
// neither (or both) are, since clicking either should trigger the same file input.
// Real-world resume-upload triggers go well beyond Greenhouse's "Attach" button --
// "Choose a File" (often a plain link, not a button), "Upload resume", "Choose file",
// "Browse", "Select a file", etc. all do the same thing: click to open a native file
// chooser that playwright-cli's own `upload` command then fills. Without recognizing
// these, findAttachButton returned null for anything but "Attach" and the automation
// never clicked anything at all -- no file chooser ever opened, for any of these sites.
// The core phrase can be the WHOLE name, or followed by "or .../to ..." instructional
// filler: confirmed live, SmartRecruiters renders its whole dropzone as one button
// literally named "Choose a file or drop it here" (the "Choose a file"/"or drop it
// here" bits are sub-labels inside it, not separate elements) -- an exact `^...$` match
// missed this. A plain prefix match (no filler constraint) is too loose though: "Browse
// jobs" would then wrongly match "browse" alone, so the trailing text after the core
// phrase has to specifically look like filler ("or drop it here", "to upload", ...),
// not arbitrary unrelated text.
// Confirmed live (Nimble Way / Comeet): "Attach Resume" -- arguably more common phrasing
// than bare "Attach" -- never matched, because the "attach" branch lacked the same
// trailing (resume|file|cv) allowance "upload" already had below. Findings like this are
// easy to miss precisely because they fail silently: the button looks right on screen,
// nothing errors, the form just never gets attached.
// Confirmed live (Jobgether, on Lever): same failure mode again, this time because the
// button reads "Attach Resume/CV" -- the compound "resume/cv" (or "resume / cv") wasn't
// one of the single bare words (resume|file|cv) either branch accepted, so the trailing
// "/cv" left over after matching "resume" broke the match. Reuses the exact
// (resume(\s*\/?\s*cv)?|cv) shape REQUIRED_FIELD_ATTACH_RE below already uses for this
// same compound-label problem, so the two patterns don't drift apart on it again.
const ATTACH_NAME_RE = /^(attach(\s*(a\s*)?(resume(\s*\/?\s*cv)?|file|cv))?|choose\s*(a\s*)?file(s)?|upload(\s*(a\s*)?(resume(\s*\/?\s*cv)?|file|cv))?|browse(\s*files?)?|select\s*(a\s*)?file(s)?)(\s+(or|to)\b.*)?$/i;
// "Choose a File" often sits right next to "Google Drive"/"Dropbox" links in the same
// widget (see Greenhouse's classic uploader) -- those trigger a cloud-storage picker
// this automation can never drive, so they must never be matched even if a future
// ATS's copy happens to otherwise resemble one of the patterns above.
const ATTACH_EXCLUDE_RE = /drive|dropbox|box\.com|onedrive|cloud/i;
// Confirmed live (Clera/Ashby): the real, required Resume field's own upload trigger isn't
// named "Attach"/"Upload" at all -- its accessible name is just the field's own label,
// "Resume*". Ashby ALSO renders a completely separate, decoy "Autofill from resume"
// section higher up the page whose button genuinely IS named "Upload file" -- that one
// only pre-fills other fields from a parsed resume, it is NOT the field the application
// actually requires. Since "Upload file" matches ATTACH_NAME_RE, findAttachButton clicked
// the decoy every time: a real file chooser opened (so nothing looked wrong), the file
// landed in the autofill-only input, and the actual required Resume field stayed empty.
// The literal trailing "*" is what distinguishes the real field button from an unrelated
// bare "Resume" link elsewhere on the page (e.g. a validation-summary "Missing entry for
// required field: Resume" item) -- so match on that, not just the word "resume" alone,
// and check it before the general ATTACH_NAME_RE scan so it always wins over a decoy.
// Confirmed live (Jobgether, on Lever): the field's own button isn't named "Resume/CV *"
// in isolation -- its accessible name is the field's label PLUS the visible button text
// concatenated together, "Resume/CV ✱ ATTACH RESUME/CV", so neither the trailing-only "$"
// anchor nor the ASCII-only "*" matched at all, and the resume silently never attached.
// Same two fixes already made for formQuestions.js's required-field detection apply here
// for the same underlying reason: Lever's own marker glyph is "✱" (HEAVY ASTERISK), not
// "*", and it isn't necessarily the END of the whole name, just the end of the field's own
// label portion of it -- so this only needs to find the marker right after "resume/cv",
// not require the string to stop there.
const REQUIRED_FIELD_ATTACH_RE = /^(resume(\s*\/?\s*cv)?|cv)\s*[*✱]/i;

export function findAttachButton(tree) {
  const candidates = [...String(tree || '').matchAll(/(button|link) "([^"]*)"([^\n]*)\[ref=([^\]]+)\]/g)]
    .map(([, role, name, attrs, ref]) => ({ role, name, attrs, ref }));
  const requiredField = candidates.find((m) => REQUIRED_FIELD_ATTACH_RE.test(m.name.trim()));
  if (requiredField) return { role: requiredField.role, name: requiredField.name, ref: requiredField.ref };
  const matches = candidates.filter(({ name }) => ATTACH_NAME_RE.test(normalize(name)) && !ATTACH_EXCLUDE_RE.test(normalize(name)));
  if (!matches.length) return null;
  // An exact "Attach" button (Greenhouse's primary pattern) wins when present; otherwise
  // prefer a visibly clickable candidate over the first raw match.
  const exactAttach = matches.find((m) => normalize(m.name) === 'attach');
  const clickable = matches.find((m) => /\[cursor=pointer\]/.test(m.attrs));
  const picked = exactAttach || clickable || matches[0];
  return { role: picked.role, name: picked.name, ref: picked.ref };
}

function withSession(session, args) {
  return session ? [`-s=${session}`, ...args] : args;
}

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[*:\s]+/g, ' ').trim();
}

function sleep(ms) {
  const finishTiming = beginTiming('fill.sleep');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  finishTiming('ok');
}
