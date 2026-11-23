import { useEffect, useState } from 'react';
import { api } from '../api/client';
export function StageOneMonitor({ runId, active, allowRecoveryActions = true }) {
  const [answers, setAnswers] = useState({});
  const [savingAnswers, setSavingAnswers] = useState(false);
  async function saveAnswers() {
    setSavingAnswers(true);
    try {
      const result = await api.post(`/api/stage-one/${runId}/answers`, { answers });
      setAnswers({});
      setMessage(result.alreadySaved ? 'These answers are already saved. Current progress is shown above.' : result.resuming ? 'Answers saved. The bot will recheck the page and continue automatically.' : `Saved ${result.saved} answers. Complete the remaining questions to continue.`);
      setStatus(previous => ({...previous,pending_questions:result.remaining}));
    }
    catch (error) { setMessage(error.message); }
    finally { setSavingAnswers(false); }
  }
  const [action, setAction] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function proceed() {
    setBusy(true);
    try { await api.post(`/api/stage-one/${runId}/action`, { action, capturedAt: status?.captured_at }); setMessage(''); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  const [status, setStatus] = useState(null);
  const labels = { open_application:'Open the selected job application', fill_profile: 'Retry applying saved answers — no need to enter them again', autofill_resume: 'Autofill with Resume — open this route', apply_manually: 'Apply Manually — open this route', use_last_application: 'Use My Last Application', apply_linkedin: 'Apply with LinkedIn — open this route', google: 'Sign in with Google', google_continue: 'Approve Google Continue for Workday with this customer account', email: 'Sign in with email', gmail: 'Open Gmail and verify employer account', recheck: 'Recheck this page and continue the workflow' };
  useEffect(() => { if (action && !status?.actions?.includes(action)) setAction(''); }, [status?.captured_at, status?.actions?.join(','), action]);
  useEffect(() => {
    let cancelled = false;
    let timer;
    async function poll() {
      try { const result = await api.get(`/api/stage-one/${runId}/monitor`); if (!cancelled) setStatus(result); } catch { /* keep previous capture */ }
      if (!cancelled && active) timer = setTimeout(poll, 1000);
    }
    poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [runId, active]);
  if (!status) return <span> · Waiting for first screenshot check.</span>;
  const captureAge=Date.now()-Date.parse((status.captured_at || '').replace(' ','T')+'Z');
  const stale=!status.capture_ok || !Number.isFinite(captureAge) || captureAge>25000;
  const image = `/api/stage-one/${runId}/monitor?image=true&auth=${encodeURIComponent(api.getAuthToken())}&t=${encodeURIComponent(status.captured_at)}`;
  const activity=busy ? {mode:'working',title:'Performing the requested action',detail:'The bot is acting. You do not need to choose another option.'} : status.activity || {mode:'observing',title:'Checking the current page',detail:status.message};
  const needsHuman=activity.requiresInput && !['review','stopped'].includes(activity.mode);
  return <div className="stage-one-monitor"><section className="application-activity" data-mode={activity.mode} role="status" aria-live="polite"><strong>{activity.title}</strong><p>{activity.detail}</p></section><span> {status.message}</span> <small>Capturing about every 10 seconds · Last successful capture: {status.captured_at} UTC · Tab: {status.host || 'unavailable'}</small><details><summary>{!stale ? 'Latest screenshot' : 'Previous screenshot — waiting for a fresh capture; not current'}</summary><img src={image} alt="Latest customer employer-tab screenshot; form inputs masked" style={{ maxWidth: '100%', width: 640 }} /></details>
    {!!status.performance && (status.performance.spans>0 || status.performance.states?.length>0) && <details><summary>Application timing ({Math.round((status.performance.workflowWallMs||status.performance.observedWallMs)/1000)}s elapsed)</summary><p>Recorded input/error pauses: {Math.round((status.performance.knownPausedMs||0)/1000)}s. Sign-in/security waiting may also appear in the state history.</p>{status.performance.pending?.map((item,index)=><p key={index}>{item.operation==='model.queue'?'Waiting for AI capacity':item.operation==='model.cooldown'?'Waiting for provider cooldown':item.operation} · {Math.max(0,Math.round((Date.now()-item.started_ms)/1000))}s</p>)}<table><thead><tr><th>Operation</th><th>Calls</th><th>Seconds</th></tr></thead><tbody>{status.performance.operations?.map(item=><tr key={item.operation}><td>{item.operation}</td><td>{item.count}</td><td>{(item.totalMs/1000).toFixed(1)}</td></tr>)}</tbody></table><small>{status.performance.notice}</small></details>}
    {!!status.review_notes?.length && <details open={activity.mode==='review'}><summary>Items for final review ({status.review_notes.length})</summary><ul>{status.review_notes.map(note=><li key={note.label}><strong>{note.label}:</strong> {note.reason} — optional field; automatic progress continued.</li>)}</ul></details>}
    {!!status.decisions?.length && <details open={status.activity?.mode==='recovering'}><summary>Goal-driven decision history · {status.decision_mode}</summary>{status.decisions.map(decision=><article key={decision.id} style={{margin:'12px 0',padding:12,border:'1px solid var(--border)',borderRadius:6}}><strong>{decision.target || decision.phase} — {decision.state}</strong><small style={{display:'block'}}>{decision.created_at} UTC · {decision.source}{decision.model ? ` · ${decision.model}` : ''}</small><p><strong>Observed:</strong> {decision.card.observation}</p><p><strong>Intended result:</strong> {decision.card.intended_result}</p><p><strong>Reason:</strong> {decision.card.reason}</p><p><strong>Answer source:</strong> {decision.card.answer_source}</p><p><strong>Success check:</strong> {decision.card.success_check}</p><p><strong>If it fails:</strong> {decision.card.failure_alternative}</p>{decision.result && <p><strong>Checked result:</strong> {decision.result}</p>}</article>)}</details>}
    {status.context?.recentSteps?.length > 0 && <details><summary>Current task and verified activity</summary><p>{status.context.customer} · {status.context.employer} · {status.context.job || status.context.url}</p><ol>{status.context.recentSteps.map((step,index)=><li key={index}>{step.created_at} · {step.step}: {step.reason}</li>)}</ol></details>}
    {!!status.saved_answers?.length && <details open={status.activity?.mode==='waiting'}><summary>Answers already saved ({status.saved_answers.length})</summary><ul>{status.saved_answers.map(answer=><li key={answer.label}><strong>{answer.label}</strong>: {answer.value} — {answer.state==='verified'?'Applied and verified':answer.state==='application_failed'?'Saved; automatic selection needs repair':'Saved; waiting to be applied'}</li>)}</ul></details>}
    {!!status.ai_drafts?.length && <details><summary>AI-drafted answers — review before submitting ({status.ai_drafts.length})</summary>{status.ai_drafts.map(draft=><p key={draft.question}><strong>{draft.question}</strong><br/>{draft.value}</p>)}</details>}
    {allowRecoveryActions && active && (needsHuman || busy) && <fieldset disabled={busy} style={{ marginTop: 12 }}>
      <legend>{status.pending_questions?.length ? 'Please provide the missing details' : 'Choose how to resolve this pause'}</legend>
      <p>{activity.detail}</p>
      {status.page_issues?.length>0 && <ul>{status.page_issues.map((issue,index)=><li key={index}><strong>{issue.label}</strong>: {issue.reason}{issue.savedValue!=null && <small style={{display:'block'}}>Answer already available: {issue.savedValue}. This is an application/verification problem; you do not need to enter it again.</small>}</li>)}</ul>}<small>{status.advice_source} · Options updated for capture {status.captured_at} UTC</small>
      {status.pending_questions?.length > 0 && <section className="workflow-answer-form">
        <h4>Answers needed for this customer</h4>

        <p>The bot is waiting for these details. Save them here; they will be reused for matching questions on this customer’s future applications.</p>
        {status.pending_questions.map((question) => <label key={question.label} style={{display:'block',marginBottom:12}}>
          {question.label}
          {question.kind==='selection' && <small style={{display:'block'}}>The saved answer could not be matched or selected. Choose the exact answer offered by this website.</small>}
          {question.options?.length ? <select value={answers[question.label] || ''} onChange={(event) => setAnswers((previous) => ({ ...previous, [question.label]: event.target.value }))}>
            <option value="">Choose an answer…</option>{question.options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select> : <input value={answers[question.label] || ''} maxLength={500} onChange={(event) => setAnswers((previous) => ({ ...previous, [question.label]: event.target.value }))} />}
        </label>)}
        <button type="button" className="btn" disabled={savingAnswers} onClick={saveAnswers}>{savingAnswers ? 'Saving answers…' : 'Save answers and fill this page'}</button>
      </section>}
      <select className="workflow-recovery-select" aria-label="Recovery action" value={action} onChange={(event) => setAction(event.target.value)}>
        <option value="">Choose an action…</option>
        {(status.actions || []).filter((id) => !['save_continue','next_page'].includes(id) && status.actions?.includes(id)).map((id) => <option key={id} value={id}>{status.action_labels?.[id] || labels[id] || id}</option>)}
      </select>{' '}
      <button type="button" className="btn" disabled={stale || !action || busy || !status.actions?.includes(action)} onClick={proceed}>{busy ? 'Starting approved action…' : 'Proceed with selected action'}</button>
      {message && !status.page_issues?.length && <p role="status">{message}</p>}
    </fieldset>}
  </div>;
}
