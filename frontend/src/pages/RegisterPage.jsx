import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { useProfile } from '../context/ProfileContext';

export function RegisterPage() {
  const navigate = useNavigate();
  const { register } = useProfile();
  const [form, setForm] = useState({
    email: '',
    password: '',
    confirm_password: '',
    name: '',
    phone: '',
    location: '',
    work_auth: '',
    years_experience: 0,
    skills: '',
    linkedin_url: '',
    github_url: '',
    portfolio_url: '',
    resume_folder: '',
    default_resume: '',
  });
  const [message, setMessage] = useState('');

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setMessage('');
    if (form.password !== form.confirm_password) {
      setMessage('Passwords do not match');
      return;
    }
    try {
      await register(form);
      navigate('/', { replace: true });
    } catch (err) {
      setMessage(err.message);
    }
  }

  return (
    <div className="auth-screen auth-screen-wide">
      <Card title="Create account and profile">
        <form onSubmit={submit}>
          <div className="form-grid">
            <Field label="Email">
              <input value={form.email} onChange={(event) => setField('email', event.target.value)} autoComplete="email" />
            </Field>
            <Field label="Password">
              <input type="password" value={form.password} onChange={(event) => setField('password', event.target.value)} autoComplete="new-password" />
            </Field>
            <Field label="Confirm password">
              <input type="password" value={form.confirm_password} onChange={(event) => setField('confirm_password', event.target.value)} autoComplete="new-password" />
            </Field>
            <Field label="Full name">
              <input value={form.name} onChange={(event) => setField('name', event.target.value)} />
            </Field>
            <Field label="Phone">
              <input value={form.phone} onChange={(event) => setField('phone', event.target.value)} />
            </Field>
            <Field label="Location">
              <input value={form.location} onChange={(event) => setField('location', event.target.value)} />
            </Field>
            <Field label="Work authorization">
              <input value={form.work_auth} onChange={(event) => setField('work_auth', event.target.value)} />
            </Field>
            <Field label="Years of experience">
              <input type="number" min="0" value={form.years_experience} onChange={(event) => setField('years_experience', Number(event.target.value))} />
            </Field>
            <Field label="LinkedIn URL">
              <input value={form.linkedin_url} onChange={(event) => setField('linkedin_url', event.target.value)} />
            </Field>
            <Field label="GitHub URL">
              <input value={form.github_url} onChange={(event) => setField('github_url', event.target.value)} />
            </Field>
            <Field label="Portfolio URL">
              <input value={form.portfolio_url} onChange={(event) => setField('portfolio_url', event.target.value)} />
            </Field>
            <Field label="Skills">
              <textarea rows="4" value={form.skills} onChange={(event) => setField('skills', event.target.value)} />
            </Field>
            <Field label="Resume folder">
              <input value={form.resume_folder} onChange={(event) => setField('resume_folder', event.target.value)} />
            </Field>
            <Field label="Default resume">
              <input value={form.default_resume} onChange={(event) => setField('default_resume', event.target.value)} />
            </Field>
          </div>
          <Button type="submit">Create account</Button>
        </form>
        {message ? <p className="error-banner">{message}</p> : null}
        <p className="muted">
          Already have an account? <Link to="/login">Login</Link>
        </p>
      </Card>
    </div>
  );
}
