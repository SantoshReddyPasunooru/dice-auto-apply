import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
export function StrictProfileReadiness({email,jobUrl,editing=false,form,setField,collapsible=false}) {
  const [status,setStatus]=useState(null);
  useEffect(()=>{
    let cancelled=false,timer;
    async function poll(){try{const next=await api.get(`/api/profile/readiness?email=${encodeURIComponent(email)}`);if(!cancelled)setStatus(next);}catch{if(!cancelled)setStatus(null);}if(!cancelled)timer=setTimeout(poll,5000);}
    poll();return()=>{cancelled=true;clearTimeout(timer);};
  },[email]);

  const summary = status
    ? status.ready
      ? 'Profile complete'
      : `Profile ${status.completed}/${status.total} complete`
    : 'Checking profile…';

  const body = <>
    <p>{status ? status.ready ? 'Profile complete — ready to start jobs.' : `Blocked: ${status.completed}/${status.total} requirements complete. Save all required profile details before starting any job.` : 'Checking required profile details…'}</p>
    {!!status?.missing?.length && <p>Missing: {status.missing.map(item=>item.label).join(', ')}.</p>}
    {editing ? <>{Object.entries({address_line1:'Street address',postal_code:'Postal code'}).map(([key,label])=><label key={key} style={{display:'block',marginBottom:10}}>{label}<input value={form[key] || ''} onChange={event=>setField(key,event.target.value)}/></label>)}<p>Save profile after making changes. Complete the other required fields and Chrome setup below. Optional demographics, address line 2, and phone extension do not block applications.</p></> : <Link to={`/profiles/${encodeURIComponent(email)}`}>Complete customer profile</Link>}
  </>;

  if (collapsible) {
    return <details className="disclosure">
      <summary>{summary}{status && !status.ready ? <span className="muted"> · tap for details</span> : null}</summary>
      <div className="disclosure-body">{body}</div>
    </details>;
  }

  return <section className="workflow-answer-form" style={{border:'1px solid var(--border)',padding:12,margin:'12px 0'}}>
    <h3>Required profile completion</h3>
    {body}
  </section>;
}
