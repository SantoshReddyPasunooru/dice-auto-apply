export function monitorRecoveryDecision({ run, observation, busy, passwordChanged, accountState }) {
  if (busy || !run || run.status !== 'error') return 'observe';
  if (/Google sign-in|identity.*match|wrong.*customer/i.test(run.error || '')) return 'needs_attention';
  if (observation.step === 'security_check') return 'needs_attention';
  if (observation.step === 'error' && /rejected|locked|No automatic retry/i.test(run.error || '') && !passwordChanged) return 'create_account_recovery';
  if (['error', 'signin', 'email_verification'].includes(observation.step) && ['creation_requested', 'verification_required'].includes(accountState)) return 'verify_account';
  if (observation.step === 'error') return passwordChanged && /rejected|locked|No automatic retry/i.test(run.error || '') ? 'resume' : 'needs_attention';
  if (/rejected|locked|No automatic retry/i.test(run.error || '') && !passwordChanged) return 'needs_password';
  return ['job', 'signin', 'signup', 'email_verification'].includes(observation.step) ? 'resume' : 'observe';
}
