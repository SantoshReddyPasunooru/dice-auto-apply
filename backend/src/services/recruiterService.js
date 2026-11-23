import * as recruiterModel from '../models/recruiterModel.js';
import * as dataService from './dataService.js';

const ENGAGED = new Set(['contacted', 'replied', 'interview', 'rtr', 'offer']);

export function listRecruiters(profileEmail, sourceFilter, limit) {
  dataService.syncRecruiters(profileEmail);
  const rows = recruiterModel.listRecruiters(profileEmail).filter((row) => {
    if (row.last_status === 'junk') return false;
    const sources = String(row.source || '').split(',').map((item) => item.trim());
    const isLinkedin = sources.includes('linkedin');
    const isInbox = sources.includes('gmail_inbox');
    if (sourceFilter === 'linkedin') return isLinkedin;
    if (sourceFilter === 'gmail') return isInbox && ENGAGED.has(row.last_status);
    return isLinkedin || (isInbox && ENGAGED.has(row.last_status));
  });
  return rows.slice(0, limit).map((row) => ({
    ts: row.last_seen,
    date: (row.last_seen || '').slice(0, 10),
    time: (row.last_seen || '').length > 10 ? row.last_seen.slice(11, 16) : '',
    name: row.name,
    email: row.email,
    company: row.company,
    title: row.title,
    location: row.location,
    source: row.source,
    status: row.last_status,
    times: row.times_contacted,
  }));
}
