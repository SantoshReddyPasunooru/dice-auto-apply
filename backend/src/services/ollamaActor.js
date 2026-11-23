import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index.js';
import { isConfirmation, pageFromCli } from './applyJudge.js';

const ALLOWED = new Set([
  'open', 'goto', 'type', 'click', 'dblclick', 'fill', 'drag', 'drop', 'hover',
  'select', 'upload', 'check', 'uncheck', 'snapshot', 'find', 'press', 'reload',
  'go-back', 'go-forward', 'screenshot', 'tab-new', 'tab-close', 'tab-select',
]);

const SHORT_SKILLS = [
  'Submit this application using playwright-cli only.',
  'Allowed commands: open, snapshot, click, fill, type, select, check, uncheck, upload, press, screenshot.',
  'Emit every playwright-cli command needed for currently visible unanswered fields this turn.',
  'Snapshot after a batch or when a dropdown needs a new tree. Never reuse a stale ref.',
  'Stop after the confirmation page.',
].join('\n');

export function compactCliOutput(stdout = '', { readFile = fs.readFileSync, exists = fs.existsSync } = {}) {
  const page = pageFromCli(stdout);
  let tree = String(stdout || '');
  const marked = tree.match(/\[Snapshot\]\(([^)]+)\)/);
  if (marked) {
    const file = marked[1].startsWith('/') ? marked[1] : path.join(config.projectRoot, marked[1]);
    if (exists(file)) tree = String(readFile(file, 'utf8'));
  }
  const controls = [...tree.matchAll(/^\s*-\s+(textbox|combobox|button|checkbox|searchbox)\b[^\n]*/gim)]
    .map((match) => match[0].trim());
  return [
    page.url ? `Page URL: ${page.url}` : '',
    page.title ? `Page Title: ${page.title}` : '',
    ...controls,
  ].filter(Boolean).join('\n');
}

export async function replayWithOllama({
  playbook,
  skillsText = '',
  session,
  headed = false,
  chat,
  runCli,
  maxTurns = 12,
  onProgress,
}) {
  const url = playbookUrl(playbook);
  const open = withSession(session, ['open', url, ...(headed ? ['--headed'] : [])]);
  let last = runCli(open);
  let lastPage = compactCliOutput(last.stdout);

  const history = [
    {
      role: 'system',
      content: [
        skillsText && skillsText.length < 800 ? skillsText : SHORT_SKILLS,
        `Use session name ${session} on every command: playwright-cli -s=${session} <command>.`,
        'Emit playwright-cli commands only.',
      ].filter(Boolean).join('\n'),
    },
    { role: 'user', content: playbook },
  ];

  let output = last.stdout || '';
  for (let turn = 0; turn < maxTurns; turn += 1) {
    const messages = [
      ...history,
      {
        role: 'user',
        content: `${lastPage}\n\nEmit every playwright-cli command for unanswered visible fields now.`,
      },
    ];
    const reply = await chat({ messages });
    const content = reply?.message?.content || '';
    history.push({ role: 'assistant', content });
    const commands = parseCliCommands(content);
    if (!commands.length) break;
    let batch = '';
    for (const command of commands) {
      last = runCli(withSession(session, command));
      batch += last.stdout || '';
    }
    output += batch;
    lastPage = compactCliOutput(batch || last.stdout);
    onProgress?.({
      turn: turn + 1,
      commands,
      last_command: commands.map((args) => args.join(' ')).join(' ; '),
      page: lastPage,
    });
    if (isConfirmation(pageFromCli(batch))) {
      return { ok: true, confirmed: true, output };
    }
  }
  return { ok: false, confirmed: false, output };
}

export function parseCliCommands(text) {
  return String(text || '').split('\n').flatMap((line) => {
    const trimmed = line.trim().replace(/^`+|`+$/g, '');
    if (!trimmed) return [];
    const body = trimmed.replace(/^playwright-cli\s+/, '').replace(/^-s=\S+\s+/, '');
    const args = splitArgs(body);
    if (!args.length || !ALLOWED.has(args[0])) return [];
    return [args];
  });
}

function playbookUrl(playbook) {
  return String(playbook || '').match(/Open the URL\s*-\s*(\S+)/i)?.[1] || '';
}

function withSession(session, args) {
  return session ? [`-s=${session}`, ...args] : args;
}

function splitArgs(line) {
  const args = [];
  const matches = String(line || '').matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g);
  for (const match of matches) {
    args.push(match[1] ?? match[2] ?? match[3]);
  }
  return args;
}
