export function isWorkdayJob(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return ['myworkdayjobs.com', 'myworkdaysite.com'].some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch { return false; }
}
