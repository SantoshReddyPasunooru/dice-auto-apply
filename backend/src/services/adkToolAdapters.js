import * as profileService from './profileService.js';
import * as runService from './runService.js';

const TOOL_CATALOG = [
  { name: 'profile.read', description: 'Read the selected profile context.', risk: 'read', requiresApproval: false },
  { name: 'profiles.list', description: 'List available profile identities without secrets.', risk: 'read', requiresApproval: false },
  { name: 'legacy.workflow.start', description: 'Start an existing provider workflow through the compatibility runtime.', risk: 'browser_mutation', requiresApproval: true },
  { name: 'legacy.workflow.stop', description: 'Stop an existing provider workflow.', risk: 'browser_mutation', requiresApproval: false },
];

export function listAdkTools() {
  return TOOL_CATALOG.map((tool) => ({ ...tool }));
}

export function executeAdkTool({ name, profileEmail, args = {}, approved = false } = {}) {
  const tool = TOOL_CATALOG.find((candidate) => candidate.name === name);
  if (!tool) throw Object.assign(new Error('Unknown ADK tool'), { status: 404 });
  if (tool.requiresApproval && !approved) throw Object.assign(new Error('Explicit approval is required for this tool'), { status: 409 });
  const email = String(profileEmail || '').trim().toLowerCase();
  if (!email) throw Object.assign(new Error('profileEmail is required'), { status: 400 });
  if (name === 'profile.read') return profileService.getProfile(email);
  if (name === 'profiles.list') return profileService.listProfiles();
  if (name === 'legacy.workflow.start') return runService.start(String(args.feature || ''), email, args);
  if (name === 'legacy.workflow.stop') return runService.stop(email, String(args.feature || ''));
  throw Object.assign(new Error('ADK tool adapter is not implemented'), { status: 501 });
}
