import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { ExperienceFilter } from '../components/features/ExperienceFilter';
import { RunControls } from '../components/features/RunControls';
import { Card } from '../components/ui/Card';
import { DataTable } from '../components/ui/DataTable';
import { Field } from '../components/ui/Field';
import { LogPanel } from '../components/ui/LogPanel';
import { PageHeader } from '../components/ui/PageHeader';
import { DEFAULT_LEVELS } from '../constants';
import { useProfile } from '../context/ProfileContext';
import { useRun } from '../hooks/useRun';

const columns = [
  { key: 'time', label: 'Time' },
  { key: 'title', label: 'Job' },
  { key: 'status', label: 'Status' },
  { key: 'url', label: 'Link', render: (row) => row.url ? <a href={row.url} target="_blank" rel="noreferrer">Open</a> : '—' },
];

export function HandshakePage() {
  const { email } = useProfile();
  const run = useRun('handshake_apply');
  const [keywords, setKeywords] = useState('software engineer, python, data analyst');
  const [eligibility, setEligibility] = useState({ levels: DEFAULT_LEVELS, maxYears: 4 });
  const [rows, setRows] = useState([]);

  useEffect(() => {
    api.get('/api/handshake-jobs?limit=200').then(setRows).catch(() => setRows([]));
  }, [email]);

  return (
    <>
      <PageHeader title="Handshake Apply" />
      <Card title="Search">
        <Field label="Keywords"><input value={keywords} onChange={(event) => setKeywords(event.target.value)} /></Field>
        <ExperienceFilter levels={eligibility.levels} maxYears={eligibility.maxYears} onChange={setEligibility} />
      </Card>
      <RunControls
        running={run.running}
        onStart={() => run.start({ keywords, experience_levels: eligibility.levels, max_required_years: eligibility.maxYears })}
        onStop={run.stop}
        onConnect={() => run.start({ login: true })}
        connectLabel="Connect Handshake"
      />
      {run.error ? <p className="error-banner">{run.error}</p> : null}
      <Card title="Live log"><LogPanel lines={run.lines} /></Card>
      <Card title="Applied jobs"><DataTable columns={columns} rows={rows} empty="No Handshake applications yet" /></Card>
    </>
  );
}
