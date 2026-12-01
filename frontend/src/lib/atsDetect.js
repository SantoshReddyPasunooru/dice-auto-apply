const ATS_PATTERNS = [
  { re: /(^|\.)myworkday(?:jobs|site)\.com$/i,             ats: 'workday' },
  { re: /greenhouse\.io/i,                 ats: 'greenhouse' },
  { re: /lever\.co/i,                      ats: 'lever' },
  { re: /ashbyhq\.com/i,                   ats: 'ashby' },
  { re: /apply\.careers\.microsoft\.com/i, ats: 'microsoft' },
  { re: /jobs\.apple\.com/i,               ats: 'apple' },
  { re: /jobs\.stripe\.com/i,              ats: 'stripe' },
  { re: /taleo\.net/i,                     ats: 'taleo' },
  { re: /icims\.com/i,                     ats: 'icims' },
  { re: /successfactors\.com/i,            ats: 'successfactors' },
  { re: /jobvite\.com/i,                   ats: 'jobvite' },
  { re: /smartrecruiters\.com/i,           ats: 'smartrecruiters' },
  { re: /workable\.com/i,                  ats: 'workable' },
  { re: /bamboohr\.com/i,                  ats: 'bamboohr' },
];

/**
 * Detect ATS platform from a job URL.
 * Returns one of: 'workday' | 'greenhouse' | 'lever' | 'ashby' |
 *                 'microsoft' | 'apple' | 'stripe' | 'taleo' | 'icims' |
 *                 'successfactors' | 'jobvite' | 'smartrecruiters' |
 *                 'workable' | 'bamboohr' | 'unknown'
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

// Human-readable label for the badge next to a job's title on the Dashboard --
// lets an admin tell at a glance which ATS a paused job is on (Lever in particular,
// since those are routed to fully-manual and need opening in the admin's own browser,
// not this app's automation Chrome window -- see atsRouting.js isLeverJob).
const ATS_LABELS = {
  workday: 'Workday',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  microsoft: 'Microsoft Careers',
  apple: 'Apple',
  stripe: 'Stripe',
  taleo: 'Taleo',
  icims: 'iCIMS',
  successfactors: 'SuccessFactors',
  jobvite: 'Jobvite',
  smartrecruiters: 'SmartRecruiters',
  workable: 'Workable',
  bamboohr: 'BambooHR',
};

export function atsLabel(url) {
  return ATS_LABELS[atsFromUrl(url)] || null;
}

/**
 * ATS types that use the teacher-student record/replay flow instead of
 * the direct automated fill flow.
 */
export const TEACHER_STUDENT_ATS = new Set(['workday']);
