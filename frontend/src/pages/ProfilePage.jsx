import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { useProfile } from '../context/ProfileContext';

const PASSPORT_TEXT = [
  ['name', 'Full name'],
  ['preferred_name', 'Preferred name'],
  ['phone', 'Phone'],
  ['linkedin_url', 'LinkedIn URL'],
  ['country', 'Country'],
  ['location', 'Location'],
  ['work_auth', 'Work authorization'],
  ['current_title', 'Current title'],
  ['years_experience', 'Years of experience'],
  ['expected_salary', 'Expected salary'],
  ['how_did_you_hear', 'How did you hear about jobs'],
  ['available_to_start', 'Available to start'],
];

const PASSPORT_SELECTS = {
  work_eligible: ['Yes', 'No'],
  needs_sponsorship: ['true', 'false'],
  open_to_relocation: ['true', 'false'],
  over_18: ['Yes', 'No'],
  non_compete: ['No', 'Yes'],
};

const EEO_TEXT = [
  ['gender', 'Gender'],
  ['hispanic', 'Hispanic / Latino'],
  ['veteran_status', 'Veteran status'],
  ['disability_status', 'Disability status'],
  ['race', 'Race / ethnicity'],
];

const DETAIL_TEXT = [
  ['address_line1', 'Address'],
  ['postal_code', 'Postal code'],
  ['visa_expiry', 'Visa / EAD expiry'],
  ['current_company', 'Current company'],
  ['max_required_years', 'Maximum required experience'],
  ['skills', 'Skills'],
  ['school', 'School'],
  ['degree', 'Degree'],
  ['field_of_study', 'Field of study'],
  ['graduation_year', 'Graduation year'],
  ['github_url', 'GitHub URL'],
  ['website_url', 'Portfolio'],
];

const DETAIL_SELECTS = {
  currently_employed: ['false', 'true'],
  preferred_work: ['Any', 'Remote', 'Onsite', 'Hybrid'],
  w2_c2c: ['W2', 'C2C', 'Both'],
};

export function ProfilePage() {
  const { email, refresh } = useProfile();
  const [form, setForm] = useState({});
  const [status, setStatus] = useState(null);
  const [resumes, setResumes] = useState({ files: [], default: '' });
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!email) return;
    api.get('/api/profile').then(setForm).catch(() => setForm({}));
    api.get('/api/status').then(setStatus).catch(() => {});
    api.get('/api/resumes').then(setResumes).catch(() => setResumes({ files: [], default: '' }));
  }, [email]);

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setMessage('');
    try {
      const { passport, id, profile_uid, ...data } = form;
      const saved = await api.post('/api/profile', data);
      setForm(saved);
      await refresh();
      setMessage('Profile saved');
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function upload(event) {
    const files = event.target.files;
    if (!files?.length) return;
    const body = new FormData();
    for (const file of files) body.append('resumes', file);
    body.append('set_default', 'true');
    try {
      await api.postForm('/api/resumes/upload', body);
      setResumes(await api.get('/api/resumes'));
      setForm(await api.get('/api/profile'));
      setMessage('Resumes uploaded');
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function chooseDefault(filename) {
    await api.post('/api/resumes/default', { filename });
    setResumes(await api.get('/api/resumes'));
    setForm(await api.get('/api/profile'));
  }

  const passport = form.passport || {};
  const missing = passport.missing || [];

  return (
    <>
      <PageHeader title="Profile" />
      <Card title="Connections">
        <div className="feature-row"><span>Gmail</span><Badge tone={status?.gmail === 'connected' ? 'connected' : 'disconnected'}>{status?.gmail || 'checking'}</Badge></div>
        <div className="feature-row"><span>Dice</span><Badge tone={status?.dice === 'connected' ? 'connected' : 'disconnected'}>{status?.dice || 'checking'}</Badge></div>
        <div className="feature-row"><span>Ollama</span><Badge tone={status?.ollama === 'running' ? 'connected' : 'disconnected'}>{status?.ollama || 'checking'}</Badge></div>
      </Card>
      <form onSubmit={save}>
        <Card title="Core Profile">
          <div className="passport-score">
            <Badge tone={passport.ready ? 'connected' : 'paused'}>
              {passport.label || 'Core profile 0/20'}
            </Badge>
            {passport.ready
              ? <p className="muted">Required answers are ready. Auto-fill can run.</p>
              : (
                <p className="muted">
                  Finish these keys before Record apply auto-fills:
                  {' '}
                  {missing.map((key) => key.replaceAll('_', ' ')).join(', ') || 'required profile fields'}
                  {missing.includes('default_resume') ? '. Set a default resume below.' : '.'}
                </p>
              )}
          </div>
          <div className="form-grid">
            {PASSPORT_TEXT.map(([key, label]) => (
              <Field key={key} label={label}>
                <input value={form[key] ?? ''} onChange={(event) => setField(key, event.target.value)} />
              </Field>
            ))}
            {Object.entries(PASSPORT_SELECTS).map(([key, options]) => (
              <Field key={key} label={key.replaceAll('_', ' ')}>
                <select
                  value={selectValue(form[key], options)}
                  onChange={(event) => setField(key, parseSelect(event.target.value))}
                >
                  <option value="">Select…</option>
                  {options.map((option) => (
                    <option key={option} value={option}>{selectLabel(key, option)}</option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
        </Card>
        <Card title="EEO (optional)">
          <p className="muted">Stored so demographic questions stay in the 95%. Decline is fine.</p>
          <div className="form-grid">
            {EEO_TEXT.map(([key, label]) => (
              <Field key={key} label={label}>
                <input value={form[key] || ''} onChange={(event) => setField(key, event.target.value)} />
              </Field>
            ))}
          </div>
        </Card>
        <Card title="Details">
          <div className="form-grid">
            {DETAIL_TEXT.map(([key, label]) => (
              <Field key={key} label={label}>
                {key === 'skills'
                  ? <textarea rows="3" value={form[key] || ''} onChange={(event) => setField(key, event.target.value)} />
                  : <input value={form[key] ?? ''} onChange={(event) => setField(key, event.target.value)} />}
              </Field>
            ))}
            {Object.entries(DETAIL_SELECTS).map(([key, options]) => (
              <Field key={key} label={key.replaceAll('_', ' ')}>
                <select value={String(form[key] ?? options[0])} onChange={(event) => {
                  setField(key, parseSelect(event.target.value));
                }}>
                  {options.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </Field>
            ))}
          </div>
          <Button type="submit">Save profile</Button>
          {message ? <p className="muted">{message}</p> : null}
        </Card>
      </form>
      <Card title="Resumes">
        <Field label="Upload PDF or DOCX"><input type="file" accept=".pdf,.docx" multiple onChange={upload} /></Field>
        <div className="level-filter">
          {resumes.files?.map((filename) => (
            <label key={filename} className="check">
              <input type="radio" name="default-resume" checked={resumes.default === filename} onChange={() => chooseDefault(filename)} />
              {filename}{resumes.default === filename ? ' (default)' : ''}
            </label>
          ))}
        </div>
      </Card>
    </>
  );
}

function parseSelect(value) {
  if (value === 'true' || value === 'false') return value === 'true';
  return value;
}

function selectValue(value, options) {
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (value == null || value === '') return '';
  const text = String(value);
  if (options.includes(text)) return text;
  if (/^(yes|true)$/i.test(text) && options.includes('Yes')) return 'Yes';
  if (/^(no|false)$/i.test(text) && options.includes('No')) return 'No';
  return text;
}

function selectLabel(key, option) {
  if (key === 'needs_sponsorship' || key === 'open_to_relocation') {
    return option === 'true' ? 'Yes' : 'No';
  }
  return option;
}
