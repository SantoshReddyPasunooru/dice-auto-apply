import { config } from '../config/index.js';
import * as gmailInboxService from './gmailInboxService.js';
import * as gmailProfileService from './gmailProfileService.js';
import * as recruiterExtractionService from './recruiterExtractionService.js';

let timer;
let running = false;

export async function syncAuthorizedProfiles() {
  if (running) return { skipped: true, reason: 'sync already running' };
  running = true;
  const results = [];
  try {
    const profiles = gmailProfileService.list({ role: 'admin' });
    for (const profile of profiles.filter((item) => item.state === 'authorized')) {
      try {
        const result = await gmailInboxService.sync({ role: 'admin' }, profile.gmail_address);
        let recruiterStatus = 'skipped';
        try {
          await recruiterExtractionService.extract({ role: 'admin' }, profile.gmail_address);
          recruiterStatus = 'ok';
        } catch {
          recruiterStatus = 'error';
        }
        results.push({ email: profile.gmail_address, status: 'ok', recruiterStatus, conversations: result.conversations?.length || 0 });
      } catch (error) {
        // One disconnected or temporarily unavailable account must not prevent
        // the remaining customer accounts from being refreshed.
        results.push({ email: profile.gmail_address, status: 'error', error: error.message });
      }
    }
    return { results };
  } finally {
    running = false;
  }
}

export function start() {
  if (timer) return timer;
  syncAuthorizedProfiles().catch(() => {});
  timer = setInterval(() => {
    syncAuthorizedProfiles().catch(() => {});
  }, config.gmailAutoSyncIntervalMs);
  timer.unref?.();
  return timer;
}

export function stop() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
