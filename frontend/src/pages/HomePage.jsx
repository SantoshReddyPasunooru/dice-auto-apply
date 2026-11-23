import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { DiceSessionPipe } from '../components/features/DiceSessionPipe';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { FEATURE_LABELS } from '../constants';
import { useProfile } from '../context/ProfileContext';

function toneFor(value) {
  if (value === 'connected' || value === 'running') return 'connected';
  if (value === 'offline' || value === 'disconnected') return 'disconnected';
  return 'stopped';
}

export function HomePage() {
  const { email } = useProfile();
  const [status, setStatus] = useState(null);
  const [stats, setStats] = useState(null);
  const [activity, setActivity] = useState([]);
  const [errors, setErrors] = useState([]);

  useEffect(() => {
    let ignore = false;
    async function load() {
      const [nextStatus, nextStats, nextActivity, nextErrors] = await Promise.all([
        api.get('/api/status'),
        api.get('/api/stats'),
        api.get('/api/activity'),
        api.get('/api/errors'),
      ]);
      if (ignore) return;
      setStatus(nextStatus);
      setStats(nextStats);
      setActivity(nextActivity);
      setErrors(nextErrors);
    }
    load().catch(() => {});
    const timer = setInterval(() => load().catch(() => {}), 4000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [email]);

  const statRows = [
    ['Dice applied', stats?.dice_applied],
    ['Companies applied', stats?.company_applied],
    ['Recruiters contacted', stats?.recruiters_total],
    ['Recruiter replies', stats?.recruiters_replied],
    ['Interviews', stats?.interviews],
    ['Dice errors', stats?.dice_errors],
  ];

  return (
    <>
      <PageHeader title="Home" />
      <DiceSessionPipe />
      <div className="grid">
        <Card title="Feature status">
          {Object.entries(FEATURE_LABELS).map(([feature, label]) => {
            const running = status?.processes?.[feature];
            return (
              <div className="feature-row" key={feature}>
                <span>{label}</span>
                <Badge tone={running ? 'running' : 'stopped'}>{running ? 'Running' : 'Stopped'}</Badge>
              </div>
            );
          })}
        </Card>
        <Card title="Results">
          {statRows.map(([label, value]) => (
            <div className="feature-row" key={label}>
              <span>{label}</span>
              <strong>{value ?? '—'}</strong>
            </div>
          ))}
        </Card>
        <Card title="Connections">
          <div className="feature-row"><span>Gmail</span><Badge tone={toneFor(status?.gmail)}>{status?.gmail || 'checking'}</Badge></div>
          <div className="feature-row"><span>Dice</span><Badge tone={toneFor(status?.dice)}>{status?.dice || 'checking'}</Badge></div>
          <div className="feature-row"><span>Ollama</span><Badge tone={toneFor(status?.ollama)}>{status?.ollama || 'checking'}</Badge></div>
        </Card>
        <Card title="Recent errors">
          {errors.length ? errors.map((item, index) => (
            <p key={index} className="feed-line">[{item.ts}] {item.feature}: {item.line}</p>
          )) : <p className="muted">No errors yet</p>}
        </Card>
        <Card title="Activity" className="span-2">
          {activity.length ? activity.map((item, index) => (
            <p key={index} className="feed-line">[{item.ts}] {item.feature}: {item.line}</p>
          )) : <p className="muted">No activity yet</p>}
        </Card>
      </div>
    </>
  );
}
