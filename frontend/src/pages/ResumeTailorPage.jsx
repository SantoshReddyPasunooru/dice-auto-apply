import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { DataTable } from '../components/ui/DataTable';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { useProfile } from '../context/ProfileContext';

const historyColumns = [
  { key: 'company', label: 'Company' },
  { key: 'client_name', label: 'Current-employer persona' },
];

export function ResumeTailorPage() {
  const { email } = useProfile();
  const [company, setCompany] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [jdText, setJdText] = useState('');
  const [employers, setEmployers] = useState([]);
  const [fields, setFields] = useState(null);
  const [history, setHistory] = useState([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function loadHistory() {
    api.get('/api/resume-tailor/history').then(setHistory).catch(() => setHistory([]));
  }

  useEffect(() => {
    api.get('/api/resume-tailor/employers').then(setEmployers).catch(() => setEmployers([]));
    loadHistory();
  }, [email]);

  function updateField(key, value) {
    setFields((current) => ({ ...current, [key]: value }));
  }

  async function generate() {
    setBusy(true);
    setMessage('Generating preview…');
    try {
      const preview = await api.post('/api/resume-tailor/preview', {
        company,
        job_title: jobTitle,
        client_name: clientName,
        jd_text: jdText,
      });
      setFields(preview);
      setMessage('Review the preview, then save.');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setMessage('Saving resume…');
    try {
      const result = await api.post('/api/resume-tailor/finalize', { fields });
      setMessage(result.docx_path ? `Saved ${result.docx_path}` : 'Saved');
      loadHistory();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Resume Tailor" />
      <Card title="Job details">
        <div className="form-grid">
          <Field label="Target company"><input value={company} onChange={(event) => setCompany(event.target.value)} /></Field>
          <Field label="Job title"><input value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} /></Field>
          <Field label="Current-employer persona">
            <input list="employers" value={clientName} onChange={(event) => setClientName(event.target.value)} placeholder="Leave blank to let the model choose" />
            <datalist id="employers">
              {employers.map((name) => <option key={name} value={name} />)}
            </datalist>
          </Field>
        </div>
        <Field label="Job description">
          <textarea rows="8" value={jdText} onChange={(event) => setJdText(event.target.value)} />
        </Field>
        <Button onClick={generate} disabled={busy}>Generate preview</Button>
        {message ? <p className="muted">{message}</p> : null}
      </Card>
      {fields ? (
        <Card title="Review and edit">
          <div className="form-grid">
            <Field label="Persona"><input value={fields.client_name || ''} onChange={(event) => updateField('client_name', event.target.value)} /></Field>
            <Field label="Role title"><input value={fields.role_title || ''} onChange={(event) => updateField('role_title', event.target.value)} /></Field>
          </div>
          <Field label="Professional summary"><textarea rows="3" value={fields.summary || ''} onChange={(event) => updateField('summary', event.target.value)} /></Field>
          <Field label="Languages and AI"><input value={fields.skills_ai || ''} onChange={(event) => updateField('skills_ai', event.target.value)} /></Field>
          <Field label="Cloud and delivery"><input value={fields.skills_cloud || ''} onChange={(event) => updateField('skills_cloud', event.target.value)} /></Field>
          <Field label="Engineering"><input value={fields.skills_engineering || ''} onChange={(event) => updateField('skills_engineering', event.target.value)} /></Field>
          {(fields.bullets || []).map((bullet, index) => (
            <Field key={index} label={`Bullet ${index + 1}`}>
              <textarea rows="2" value={bullet} onChange={(event) => {
                const bullets = [...fields.bullets];
                bullets[index] = event.target.value;
                updateField('bullets', bullets);
              }} />
            </Field>
          ))}
          <Button onClick={save} disabled={busy}>Save resume</Button>
        </Card>
      ) : null}
      <Card title="Previously generated">
        <Button variant="ghost" onClick={loadHistory}>Refresh</Button>
        <DataTable columns={historyColumns} rows={history} empty="No tailored resumes yet" />
      </Card>
    </>
  );
}
