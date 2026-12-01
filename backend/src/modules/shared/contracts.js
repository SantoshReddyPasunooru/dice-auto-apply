/** Stable backend boundary contracts; payloads must already be redacted. */

export const AGENT_RUN_STATUSES = Object.freeze([
  'created', 'running', 'waiting_approval', 'paused', 'verified', 'completed', 'cancelled', 'failed',
]);

export function errorEnvelope(code, message, { retryable = false, details = {} } = {}) {
  return { code, message, retryable, details };
}

export function assertKnownStatus(status) {
  if (!AGENT_RUN_STATUSES.includes(status)) throw new Error(`Unknown agent run status: ${status}`);
  return status;
}
