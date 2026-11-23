import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

export function safeEmail(email) {
  return String(email || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function safeFilename(name) {
  const base = path.basename(String(name || ''));
  return base.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function profileDir(email) {
  return path.join(os.homedir(), `.dice-playwright-profile-${safeEmail(email)}`);
}

export function diceSessionDir(email) {
  const home = os.homedir();
  let entries = [];
  try {
    entries = fs.readdirSync(home, { withFileTypes: true });
  } catch {
    entries = [];
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('.dice-')) continue;
    const marker = path.join(home, entry.name, '.profile_email');
    try {
      if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim().toLowerCase() === email.toLowerCase()) {
        return path.join(home, entry.name);
      }
    } catch {
      // Ignore unreadable session directories.
    }
  }
  const keyed = profileDir(email);
  return keyed;
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const source = String(text || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    if (row.some((value) => value !== '')) rows.push(row);
  }
  if (!rows.length) return [];

  const headers = rows[0].map((header) => header.trim());
  return rows.slice(1).map((columns) => {
    const record = {};
    headers.forEach((header, index) => {
      record[header] = columns[index] ?? '';
    });
    return record;
  });
}

export function readCsv(file) {
  try {
    if (!fs.existsSync(file)) return [];
    return parseCsv(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}
