export function isWorkdayJob(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return ['myworkdayjobs.com', 'myworkdaysite.com'].some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch { return false; }
}

// Confirmed live (Jobgether, repeatedly, across many postings): Lever's own bot-protection
// (hCaptcha) escalates to an actual image challenge once a session looks automated enough
// -- our own probeSubmit network-block, every fill/reload cycle, every rapid retry all add
// up to exactly that signature. No fix on our side makes a CAPTCHA solvable by code (and
// building one would mean deliberately defeating Lever's anti-bot protection, not fixing a
// bug), so Lever is routed to fully manual instead: the bot opens the tab and stops there,
// same as Workday's own "sign in yourself" carve-out above -- never filling a field,
// clicking Submit, or touching the page in any way that could trip the same challenge.
export function isLeverJob(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'jobs.lever.co' || host.endsWith('.lever.co');
  } catch { return false; }
}
