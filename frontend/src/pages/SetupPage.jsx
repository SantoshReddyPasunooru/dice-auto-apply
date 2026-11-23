import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { useProfile } from '../context/ProfileContext';

export function SetupPage() {
  const { email, select, refresh } = useProfile();
  const [draftEmail, setDraftEmail] = useState(email);
  const [form, setForm] = useState({ name: '', phone: '', location: '', work_auth: 'OPT', years_experience: 0, skills: '' });
  const [status, setStatus] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => { setDraftEmail(email); }, [email]);

  useEffect(() => {
    if (!draftEmail) return;
    api.get(`/api/setup/status?profile=${encodeURIComponent(draftEmail)}`).then(setStatus).catch(() => {});
  }, [draftEmail]);

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveProfile(event) {
    event.preventDefault();
    select(draftEmail);
    try {
      await api.post('/api/setup/profile', form);
      await refresh();
      setStatus(await api.get('/api/setup/status'));
      setMessage('Profile saved');
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function upload(path, field, file) {
    if (!file) return;
    select(draftEmail);
    const body = new FormData();
    body.append(field, file);
    try {
      await api.postForm(path, body);
      setStatus(await api.get('/api/setup/status'));
      setMessage('Uploaded');
    } catch (err) {
      setMessage(err.message);
    }
  }

  return (
    <>
      <PageHeader title="Setup" />
      <Card title="Profile email">
        <Field label="Email">
          <input value={draftEmail} onChange={(event) => setDraftEmail(event.target.value)} placeholder="you@gmail.com" />
        </Field>
        <div className="row">
          <Badge tone={status?.profile ? 'connected' : 'stopped'}>Profile {status?.profile ? 'ready' : 'missing'}</Badge>
          <Badge tone={status?.resume ? 'connected' : 'stopped'}>Resume {status?.resume ? 'ready' : 'missing'}</Badge>
          <Badge tone={status?.gmail ? 'connected' : 'stopped'}>Gmail credentials {status?.gmail ? 'ready' : 'missing'}</Badge>
        </div>
      </Card>
      <form onSubmit={saveProfile}>
        <Card title="About you">
          <div className="form-grid">
            <Field label="Full name"><input value={form.name} onChange={(event) => setField('name', event.target.value)} required /></Field>
            <Field label="Phone"><input value={form.phone} onChange={(event) => setField('phone', event.target.value)} required /></Field>
            <Field label="Location"><input value={form.location} onChange={(event) => setField('location', event.target.value)} /></Field>
            <Field label="Work authorization"><input value={form.work_auth} onChange={(event) => setField('work_auth', event.target.value)} /></Field>
            <Field label="Years of experience"><input type="number" min="0" value={form.years_experience} onChange={(event) => setField('years_experience', Number(event.target.value))} /></Field>
            <Field label="Skills"><textarea rows="3" value={form.skills} onChange={(event) => setField('skills', event.target.value)} /></Field>
          </div>
          <Button type="submit">Save profile</Button>
        </Card>
      </form>
      <Card title="Files">
        <Field label="Resume (PDF or DOCX)">
          <input type="file" accept=".pdf,.docx" onChange={(event) => upload('/api/setup/resume', 'resume', event.target.files?.[0])} />
        </Field>
        <Field label="Gmail OAuth credentials JSON">
          <input type="file" accept="application/json,.json" onChange={(event) => upload('/api/setup/gmail-creds', 'creds', event.target.files?.[0])} />
        </Field>
        {message ? <p className="muted">{message}</p> : null}
      </Card>
    </>
  );
}
