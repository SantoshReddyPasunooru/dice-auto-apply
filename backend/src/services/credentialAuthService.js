import { randomBytes } from 'node:crypto';
import { fillFromPlaybook } from './playbookFill.js';

/**
 * Inspect an ARIA snapshot string and classify the page as:
 *   'application' | 'login' | 'signup' | 'unknown'
 */
export function detectPageType(tree) {
  const t = String(tree || '');
  const hasResume   = /group "Resume|textbox.*resume|attach.*resume/i.test(t);
  const hasPhone    = /textbox "Phone/i.test(t);
  const hasFirst    = /textbox "First Name/i.test(t);
  const hasLast     = /textbox "Last Name/i.test(t);
  const hasEmail    = /textbox "Email/i.test(t);
  const hasPassword = /textbox "Password/i.test(t);
  const hasConfirm  = /textbox "Confirm Password|textbox "Re-enter Password|textbox "Repeat Password/i.test(t);

  // Signup: password field + confirm password field
  if (hasPassword && hasConfirm) return 'signup';
  // Login: password field + email/username, but no resume (which would indicate an app form)
  if (hasPassword && !hasResume) return 'login';
  // Application: at least 2 of the typical application-form signals
  const appSignals = [hasFirst, hasLast, hasEmail, hasResume, hasPhone].filter(Boolean).length;
  if (appSignals >= 2) return 'application';
  return 'unknown';
}

/** Strip "www." and return the bare hostname. */
export function extractDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

/**
 * Generate a 16-character random password containing at least one uppercase,
 * one lowercase, one digit, and one symbol character.
 */
export function generatePassword() {
  const upper   = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lower   = 'abcdefghijklmnopqrstuvwxyz';
  const digits  = '0123456789';
  const symbols = '!@#$%^&*';
  const all     = upper + lower + digits + symbols;

  const bytes = randomBytes(16);
  // Guarantee at least one character from each category
  const result = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < 16; i++) {
    result.push(all[bytes[i] % all.length]);
  }
  // Fisher-Yates shuffle using the same random bytes
  for (let i = result.length - 1; i > 0; i--) {
    const j = bytes[i % bytes.length] % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result.join('');
}

/**
 * Fill a signup form using a minimal inline playbook.
 * Fills Email, optional First/Last Name, Password, and all confirm-password variants.
 */
export function fillSignupForm(runFn, session, tree, person, password) {
  const lines = ['# Sign up', '', '1. Fill these details'];

  if (person.email)  lines.push(`Email - fill - ${person.email}`);

  if (person.name) {
    const parts = String(person.name || '').trim().split(/\s+/);
    if (parts.length >= 2) {
      lines.push(`First Name - fill - ${parts[0]}`);
      lines.push(`Last Name - fill - ${parts.slice(1).join(' ')}`);
    }
  }

  lines.push(`Password - fill - ${password}`);
  lines.push(`Confirm Password - fill - ${password}`);
  lines.push(`Re-enter Password - fill - ${password}`);
  lines.push(`Repeat Password - fill - ${password}`);

  fillFromPlaybook({ session, playbook: lines.join('\n'), run: runFn, tree });
}

/**
 * Fill a login form using a minimal inline playbook.
 * Fills Email and Password.
 */
export function fillLoginForm(runFn, session, tree, person, password) {
  const lines = [
    '# Log in',
    '',
    '1. Fill these details',
    `Email - fill - ${person.email}`,
    `Password - fill - ${password}`,
  ];
  fillFromPlaybook({ session, playbook: lines.join('\n'), run: runFn, tree });
}
