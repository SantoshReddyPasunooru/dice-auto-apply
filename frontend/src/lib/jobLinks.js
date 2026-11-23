export const SELECTED_JOB_LINK_KEY = 'selectedJobLinkUrl';
export const SELECTED_JOB_LINK_URLS_KEY = 'selectedJobLinkUrls';

export function derivedCompany(job) {
  if (job?.company && !/^(job-boards|boards|jobs|careers|apply|www|embed)$/i.test(job.company)) {
    return job.company;
  }
  try {
    const parsed = new URL(job.url);
    const forName = parsed.searchParams.get('for');
    if (forName) return forName;
    const host = parsed.hostname.replace(/^www\./i, '');
    const pathSeg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (/(greenhouse\.io|lever\.co|ashbyhq\.com)$/i.test(host) && pathSeg && !/^(embed|job-boards|boards)$/i.test(pathSeg)) {
      return pathSeg;
    }
  } catch {
    return '';
  }
  return '';
}

export function jobLabel(job) {
  if (!job) return '';
  return job.title || derivedCompany(job) || job.url;
}

export function readSelectedJobUrl() {
  return localStorage.getItem(SELECTED_JOB_LINK_KEY) || '';
}

export function writeSelectedJobUrl(jobUrl) {
  if (jobUrl) localStorage.setItem(SELECTED_JOB_LINK_KEY, jobUrl);
  else localStorage.removeItem(SELECTED_JOB_LINK_KEY);
}

export function readSelectedJobUrls() {
  try {
    const raw = JSON.parse(localStorage.getItem(SELECTED_JOB_LINK_URLS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((url) => typeof url === 'string' && url) : [];
  } catch {
    return [];
  }
}

export function writeSelectedJobUrls(jobUrls) {
  const unique = [...new Set((jobUrls || []).filter(Boolean))];
  if (unique.length) localStorage.setItem(SELECTED_JOB_LINK_URLS_KEY, JSON.stringify(unique));
  else localStorage.removeItem(SELECTED_JOB_LINK_URLS_KEY);
}
