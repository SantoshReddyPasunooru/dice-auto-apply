const ATS_PATTERNS = [
  { re: /(^|\.)myworkday(?:jobs|site)\.com$/i,             ats: 'workday' },
  { re: /greenhouse\.io/i,                 ats: 'greenhouse' },
  { re: /lever\.co/i,                      ats: 'lever' },
  { re: /ashbyhq\.com/i,                   ats: 'ashby' },
  { re: /apply\.careers\.microsoft\.com/i, ats: 'microsoft' },
  { re: /jobs\.apple\.com/i,               ats: 'apple' },
  { re: /jobs\.stripe\.com/i,              ats: 'stripe' },
];

/**
 * Detect ATS platform from a job URL.
 * Returns one of: 'workday' | 'greenhouse' | 'lever' | 'ashby' |
 *                 'microsoft' | 'apple' | 'stripe' | 'unknown'
 */
export function atsFromUrl(url) {
  try {
    const host = new URL(url).hostname;
    for (const { re, ats } of ATS_PATTERNS) {
      if (re.test(host)) return ats;
    }
  } catch {
    // invalid URL
  }
  return 'unknown';
}

/**
 * ATS types that use the teacher-student record/replay flow instead of
 * the direct automated fill flow.
 */
export const TEACHER_STUDENT_ATS = new Set(['workday']);
