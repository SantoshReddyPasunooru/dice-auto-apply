const PHRASES = [
  'thank you for applying',
  'thanks for your interest',
  'thanks for applying',
  'application received',
  "we've received your application",
  'we have received your application',
];

export function isConfirmation({ url = '', title = '', body = '' } = {}) {
  if (String(url).toLowerCase().includes('confirmation')) return true;
  const text = `${title} ${body}`.toLowerCase();
  return PHRASES.some((phrase) => text.includes(phrase));
}

export function pageFromCli(stdout = '') {
  const url = String(stdout).match(/Page URL:\s*(.+)/i)?.[1]?.trim() || '';
  const title = String(stdout).match(/Page Title:\s*(.+)/i)?.[1]?.trim() || '';
  return { url, title, body: stdout };
}
