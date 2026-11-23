import { useState } from 'react';
import { api } from '../api/client';
export function ChromeSetup({ email, onVerified }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function setup(action) {
    setBusy(true);
    setMessage(action === 'open' ? 'Opening customer Chrome…' : 'Checking customer sign-in…');
    try {
      await api.post('/api/chrome-profiles/setup', { email, action });
      setMessage(action === 'open' ? `Sign in as ${email} in the Chrome window, then click Verify sign-in here.` : 'Sign-in verified. This Chrome profile is saved for future applications.');
      if (action === 'verify') onVerified?.();
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <div>
    <button type="button" className="btn" disabled={busy} onClick={() => setup('open')}>Set up / open customer Chrome</button>{' '}
    <button type="button" className="btn" disabled={busy} onClick={() => setup('verify')}>Verify sign-in</button>
    {message && <p role="status" aria-live="polite">{message}</p>}
  </div>;
}
