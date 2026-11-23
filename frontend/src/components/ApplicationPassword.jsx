import { useEffect, useState } from 'react';
import { api } from '../api/client';
export function ApplicationPassword({ email, scope = 'default' }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => { let cancelled = false; setPassword(''); setShow(false); setSaved(false); api.get(`/api/application-password?email=${encodeURIComponent(email)}&scope=${encodeURIComponent(scope)}`).then((result) => { if (!cancelled) setSaved(result.saved); }).catch((error) => { if (!cancelled) setMessage(error.message); }); return () => { cancelled = true; }; }, [email, scope]);
  async function save() {
    setBusy(true);
    try { await api.post('/api/application-password', { email, password, scope }); setPassword(''); setShow(false); setSaved(true); setMessage('Password saved.'); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  async function reveal() {
    if (show) { setShow(false); setPassword(''); return; }
    setBusy(true);
    try { const result = await api.get(`/api/application-password?email=${encodeURIComponent(email)}&scope=${encodeURIComponent(scope)}&reveal=true`); setPassword(result.password || password); setShow(true); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <section>
    <h3>{scope === 'default' ? 'Application website sign-in' : `Existing employer password: ${scope}`}</h3>
    <p>{email} · {saved ? 'Password saved' : 'No password saved'}</p>
    <label>{scope === 'default' ? 'Password for new employer accounts' : 'Password for this employer'} <input type={show ? 'text' : 'password'} value={password} autoComplete="new-password" onChange={(event) => setPassword(event.target.value)} placeholder={saved ? 'Enter a replacement password' : 'Enter password'} /></label>
    <button className="btn" type="button" disabled={busy || !password} onClick={save}>Save password</button>{' '}
    <button className="btn" type="button" disabled={busy} onClick={reveal}>{show ? 'Hide' : 'Show saved password'}</button>
    <p className="muted">Used to create employer application accounts. This is not your Google or Gmail password. Existing employer accounts may use different passwords. Saving other profile details does not erase this password.</p>
    {message && <p role="status">{message}</p>}
  </section>;
}
