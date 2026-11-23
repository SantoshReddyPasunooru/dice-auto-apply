import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function extractResumeText(filePath) {
  const file = String(filePath || '').trim();
  if (!file || !fs.existsSync(file)) return '';
  try {
    if (!fs.statSync(file).isFile()) return '';
  } catch {
    return '';
  }
  const ext = path.extname(file).toLowerCase();
  try {
    if (ext === '.docx') return docxText(file);
    if (ext === '.pdf') return pdfText(file);
    if (ext === '.txt' || ext === '.md') return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
  return '';
}

function docxText(file) {
  const xml = execFileSync('unzip', ['-p', file, 'word/document.xml'], {
    encoding: 'utf8',
    maxBuffer: 8_000_000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return String(xml)
    .replace(/<w:tab[^/]*\/>/g, '\t')
    .replace(/<w:br[^/]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pdfText(file) {
  return execFileSync('pdftotext', ['-layout', file, '-'], {
    encoding: 'utf8',
    maxBuffer: 8_000_000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}
