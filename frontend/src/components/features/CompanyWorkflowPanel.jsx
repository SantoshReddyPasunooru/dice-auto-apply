import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

const STATUS_TONE = {
  paused: 'paused',
  running: 'running',
  applied: 'connected',
  failed: 'disconnected',
};

const STATUS_LABEL = {
  paused: 'Waiting for you',
  running: 'Applying now',
  applied: 'Submitted',
  failed: 'Blocked',
};

const STEPS = [
  { id: 'started', label: 'Started' },
  { id: 'filling', label: 'Filling form' },
  { id: 'waiting', label: 'Needs you' },
  { id: 'submitted', label: 'Submitted' },
];

function stepClass(status, stepId) {
  if (status === 'failed' && stepId === 'submitted') return 'is-blocked';
  if (status === 'failed' && stepId === 'waiting') return 'is-done';
  if (status === 'running' && stepId === 'filling') return 'is-current';
  if (status === 'paused' && stepId === 'waiting') return 'is-current';
  if (status === 'applied' && stepId === 'submitted') return 'is-current';
  if (stepId === 'started') return 'is-done';
  if (stepId === 'filling' && ['paused', 'applied', 'failed'].includes(status)) return 'is-done';
  if (stepId === 'waiting' && status === 'applied') return 'is-done';
  if (stepId === 'submitted' && status === 'applied') return 'is-done';
  return '';
}

function stepLabel(status, step) {
  if (status === 'failed' && step.id === 'submitted') return 'Blocked';
  return step.label;
}

function formatWhen(value) {
  if (!value) return '';
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function CompanyWorkflowPanel({ company }) {
  const [detail, setDetail] = useState(null);
  const [playbook, setPlaybook] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  function load() {
    if (!company) return;
    api.get(`/api/companies/${encodeURIComponent(company)}/workflow`)
      .then((data) => {
        setDetail(data);
        setError('');
        if (data.paused?.playbook_text != null) setPlaybook(data.paused.playbook_text);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    setError('');
    load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [company]);

  async function runPaused() {
    if (!detail?.paused?.thread_id) return;
    setSaving(true);
    setError('');
    try {
      await api.put(`/api/companies/${encodeURIComponent(company)}/workflow/playbook`, {
        thread_id: detail.paused.thread_id,
        playbook,
      });
      await api.post(`/api/companies/${encodeURIComponent(company)}/workflow/run`, {
        thread_id: detail.paused.thread_id,
      });
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (!company) return null;
  const latest = detail?.latest;
  const paused = detail?.paused;
  const families = detail?.families || [];
  const threads = detail?.threads || [];

  return (
    <Card title={`${company} application status`}>
      {error ? <p className="error-banner">{error}</p> : null}

      <div className="workflow-status">
        {latest ? (
          <>
            <div className="workflow-status-head">
              <Badge tone={STATUS_TONE[latest.status] || 'stopped'}>
                {STATUS_LABEL[latest.status] || latest.status}
              </Badge>
              <span className="workflow-status-mode">{latest.mode === 'replay' ? 'Replay' : 'First-time explore'}</span>
              {latest.family_label ? <span className="badge">{latest.family_label}</span> : null}
            </div>
            <p className="workflow-status-title">
              {latest.job_title || 'Job title not stored yet'}
            </p>
            <p className="workflow-status-summary">{detail.summary}</p>
            <ol className="workflow-steps">
              {STEPS.map((step) => (
                <li key={step.id} className={`workflow-step ${stepClass(latest.status, step.id)}`}>
                  {stepLabel(latest.status, step)}
                </li>
              ))}
            </ol>
            <p className="workflow-next"><strong>Next:</strong> {detail.next_action}</p>
            {latest.job_url ? (
              <p className="muted"><a href={latest.job_url} target="_blank" rel="noreferrer">Open job posting</a></p>
            ) : null}
            {latest.error_text && latest.status !== 'applied' ? (
              <p className="error-banner">{latest.error_text}</p>
            ) : null}
            {latest.updated_at ? <p className="muted">Last update {formatWhen(latest.updated_at)}</p> : null}
          </>
        ) : (
          <p className="workflow-status-summary">No apply has been started for {company} yet.</p>
        )}
      </div>

      {threads.length ? (
        <>
          <h3 className="workflow-subhead">Recent applies</h3>
          <ul className="workflow-thread-list">
            {threads.map((thread) => (
              <li key={thread.thread_id}>
                <Badge tone={STATUS_TONE[thread.status] || 'stopped'}>
                  {STATUS_LABEL[thread.status] || thread.status}
                </Badge>
                <span>{thread.job_title || thread.thread_id}</span>
                <span className="muted">{formatWhen(thread.updated_at)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h3 className="workflow-subhead">Saved form families</h3>
      <div className="workflow-families">
        {families.length ? families.map((family) => (
          <span key={family.fingerprint} className="badge" title={family.fingerprint}>
            {family.label}
          </span>
        )) : <p className="muted">None yet. A family is saved after the first successful submit.</p>}
      </div>

      {paused ? (
        <div className="workflow-hitl">
          <FieldBlock label="Playbook (.md) — this is the only thing you edit">
            <textarea
              className="workflow-playbook"
              rows="16"
              value={playbook}
              onChange={(event) => setPlaybook(event.target.value)}
            />
          </FieldBlock>
          <div className="workflow-debug">
            <FieldBlock label="Error screenshot">
              {paused.screenshot_path ? (
                <img
                  className="workflow-shot"
                  alt="Apply error"
                  src={api.workflowScreenshotUrl(company, paused.thread_id)}
                />
              ) : <p className="muted">No screenshot yet.</p>}
            </FieldBlock>
            <Button onClick={runPaused} disabled={saving}>Run</Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

function FieldBlock({ label, children }) {
  return (
    <label className="field">
      {label}
      {children}
    </label>
  );
}
