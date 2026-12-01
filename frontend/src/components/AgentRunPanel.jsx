import { useEffect, useMemo, useState } from 'react';
import { agentRunsApi } from '../api/agentRuns';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Field } from './ui/Field';

const TONES = { planning: 'paused', awaiting_approval: 'paused', running: 'running', paused: 'paused', completed: 'connected', failed: 'disconnected', cancelled: 'stopped' };
const LABELS = { planning: 'Planning', awaiting_approval: 'Approval needed', running: 'Running', paused: 'Paused', completed: 'Verified complete', failed: 'Failed', cancelled: 'Cancelled' };

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function Timeline({ events = [] }) {
  if (!events.length) return <p className="muted">No agent events yet.</p>;
  return (
    <ol className="agent-timeline">
      {events.slice().reverse().map((event) => (
        <li key={event.id}>
          <span className="agent-timeline-dot" />
          <div><strong>{event.event_type}</strong><span className="muted">{formatDate(event.created_at)}</span></div>
        </li>
      ))}
    </ol>
  );
}

export function AgentRunPanel({ profileEmail, isAdmin }) {
  const [runs, setRuns] = useState([]);
  const [tools, setTools] = useState([]);
  const [goal, setGoal] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [mode, setMode] = useState('shadow');
  const [selectedId, setSelectedId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    if (!profileEmail) return;
    try {
      const [nextRuns, nextTools] = await Promise.all([agentRunsApi.list(profileEmail), agentRunsApi.tools()]);
      setRuns(nextRuns || []);
      setTools(nextTools || []);
      setSelectedId((current) => current || nextRuns?.[0]?.id || null);
      setError('');
    } catch (err) { setError(err.message); }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [profileEmail]);

  const selected = useMemo(() => runs.find((run) => run.id === selectedId) || runs[0], [runs, selectedId]);

  async function act(action, fn) {
    setBusy(true); setError(''); setMessage('');
    try { const next = await fn(); setRuns((current) => current.map((run) => run.id === next.id ? next : run)); setSelectedId(next.id); setMessage(action); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function create(event) {
    event.preventDefault();
    if (!goal.trim() || !profileEmail) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const run = await agentRunsApi.create({ profileEmail, goal: goal.trim(), jobUrl: jobUrl.trim() || undefined, mode });
      setRuns((current) => [run, ...current]); setSelectedId(run.id); setGoal(''); setJobUrl(''); setMessage('Agent run created.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const approvalEvent = selected?.events?.slice().reverse().find((event) => event.event_type === 'approval.requested');
  const selectedAction = approvalEvent?.payload?.action || 'guarded_action';

  return (
    <Card title="ADK agent coordinator">
      <p className="muted agent-panel-intro">Plan and monitor agent work for this customer. Shadow mode proposes work without enabling guarded actions.</p>
      <form className="agent-run-form" onSubmit={create}>
        <Field label="Goal"><textarea value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Example: review this job and prepare an application plan" rows="2" required /></Field>
        <div className="form-grid">
          <Field label="Job URL (optional)"><input value={jobUrl} onChange={(event) => setJobUrl(event.target.value)} placeholder="https://…" /></Field>
          <Field label="Agent mode"><select value={mode} onChange={(event) => setMode(event.target.value)}><option value="shadow">Shadow — proposals only</option><option value="active">Active — approval still required</option><option value="off">Off</option></select></Field>
        </div>
        <Button type="submit" disabled={busy || !profileEmail || mode === 'off'}>{busy ? 'Starting…' : 'Start agent run'}</Button>
      </form>
      {error ? <p className="error-banner agent-panel-message">{error}</p> : null}
      {message ? <p className="success-banner agent-panel-message">{message}</p> : null}
      <div className="agent-panel-layout">
        <div>
          <h3 className="agent-subheading">Runs</h3>
          {runs.length ? runs.map((run) => (
            <button type="button" className={`agent-run-list-item ${selected?.id === run.id ? 'is-selected' : ''}`} key={run.id} onClick={() => setSelectedId(run.id)}>
              <span>{run.goal}</span><Badge tone={TONES[run.status] || 'stopped'}>{LABELS[run.status] || run.status}</Badge>
            </button>
          )) : <p className="muted">No ADK runs for this customer yet.</p>}
        </div>
        <div>
          <h3 className="agent-subheading">Run timeline</h3>
          {selected ? (
            <>
              <div className="feature-row"><span className="muted">Phase</span><strong>{selected.phase}</strong></div>
              <div className="feature-row"><span className="muted">Created</span><span>{formatDate(selected.created_at)}</span></div>
              <Timeline events={selected.events} />
              <div className="customer-actions agent-run-actions">
                {selected.status === 'planning' && <Button variant="ghost" disabled={busy} onClick={() => act('Approval requested.', () => agentRunsApi.requestApproval(selected.id, profileEmail, 'guarded_action'))}>Request approval</Button>}
                {selected.status === 'awaiting_approval' && isAdmin && <Button disabled={busy} onClick={() => act('Approval granted.', () => agentRunsApi.approve(selected.id, profileEmail, selectedAction))}>Approve guarded action</Button>}
                {selected.status === 'running' && <Button variant="ghost" disabled={busy} onClick={() => act('Verification recorded.', () => agentRunsApi.verify(selected.id, profileEmail, { page_state: 'reviewed_in_ui' }))}>Record verification</Button>}
                {selected.status === 'running' && selected.verified_at && <Button disabled={busy} onClick={() => act('Run completed.', () => agentRunsApi.complete(selected.id, profileEmail, { summary: 'Completed from agent coordinator' }))}>Complete run</Button>}
                {!['completed', 'cancelled', 'failed'].includes(selected.status) && <Button variant="ghost" disabled={busy} onClick={() => act('Run paused.', () => agentRunsApi.pause(selected.id, profileEmail))}>Pause</Button>}
                {selected.status === 'paused' && <Button variant="ghost" disabled={busy} onClick={() => act('Run resumed.', () => agentRunsApi.resume(selected.id, profileEmail))}>Resume</Button>}
                {!['completed', 'cancelled', 'failed'].includes(selected.status) && <Button variant="danger" disabled={busy} onClick={() => act('Run cancelled.', () => agentRunsApi.cancel(selected.id, profileEmail, 'Cancelled from dashboard'))}>Cancel</Button>}
              </div>
            </>
          ) : <p className="muted">Select a run to inspect its checkpoints.</p>}
        </div>
      </div>
      <details className="agent-tools-disclosure"><summary>Available guarded tools ({tools.length})</summary><div className="agent-tool-list">{tools.map((tool) => <div className="feature-row" key={tool.name}><span><strong>{tool.name}</strong><small className="muted">{tool.description}</small></span><Badge tone={tool.requiresApproval ? 'paused' : undefined}>{tool.risk}</Badge></div>)}</div></details>
    </Card>
  );
}
