import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { useProfile } from '../context/ProfileContext';

export function LoginPage() {
  const navigate = useNavigate();
  const { login, error } = useProfile();
  const [email, setEmail] = useState('santoshreddypasu@gmail.com');
  const [password, setPassword] = useState('Yagnesh+12345');
  const [message, setMessage] = useState('');

  async function submit(event) {
    event.preventDefault();
    setMessage('');
    try {
      await login(email, password);
      navigate('/', { replace: true });
    } catch (err) {
      setMessage(err.message);
    }
  }

  return (
    <div className="auth-screen">
      <Card title="Login">
        <form onSubmit={submit}>
          <Field label="Email">
            <input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
          </Field>
          <Field label="Password">
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
          </Field>
          <Button type="submit">Login</Button>
        </form>
        {message || error ? <p className="error-banner">{message || error}</p> : null}
        <p className="muted">
          New here? <Link to="/register">Create an account</Link>
          {' '}· Admin: admin1@gmail.com
        </p>
      </Card>
    </div>
  );
}
