import { useEffect, useState } from 'react';
import { api } from '../api/client';
export function EmployerReadiness({ email, jobUrl }) {
  const [readiness, setReadiness] = useState(null);
  useEffect(() => {
    let cancelled = false;
    let timer;
    async function refresh() {
      try {
        const result = await api.get(`/api/stage-one/readiness?email=${encodeURIComponent(email)}&url=${encodeURIComponent(jobUrl)}`);
        if (!cancelled) setReadiness(result);
      } catch { if (!cancelled) setReadiness({ nextAction: 'Could not check sign-in readiness' }); }
      if (!cancelled) timer = setTimeout(refresh, 5000);
    }
    refresh();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [email, jobUrl]);
  return <p className="muted" role="status">{readiness ? `${readiness.nextAction} · Employer account: ${readiness.accountState || 'not checked'}` : 'Checking sign-in readiness…'}</p>;
}
