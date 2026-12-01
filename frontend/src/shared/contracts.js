/** Shared UI shapes; components must receive redacted API payloads only. */

export const AGENT_RUN_STATUSES = Object.freeze([
  'created', 'running', 'waiting_approval', 'paused', 'verified', 'completed', 'cancelled', 'failed',
]);

export function isTerminalAgentRun(status) {
  return ['completed', 'cancelled', 'failed'].includes(status);
}
