import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { RunControls } from '../components/features/RunControls';
import { Card } from '../components/ui/Card';
import { DataTable } from '../components/ui/DataTable';
import { LogPanel } from '../components/ui/LogPanel';
import { PageHeader } from '../components/ui/PageHeader';
import { useProfile } from '../context/ProfileContext';
import { useRun } from '../hooks/useRun';

const columns = [
  { key: 'date', label: 'Date' },
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'company', label: 'Company' },
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status' },
];

export function GmailPage() {
  const { email } = useProfile();
  const run = useRun('gmail_monitor');
  const [rows, setRows] = useState([]);

  useEffect(() => {
    api.get('/api/recruiters?src=gmail&limit=500').then(setRows).catch(() => setRows([]));
  }, [email]);

  return (
    <>
      <PageHeader title="Gmail Monitor" />
      <RunControls running={run.running} onStart={() => run.start()} onStop={run.stop} />
      {run.error ? <p className="error-banner">{run.error}</p> : null}
      <Card title="Live log"><LogPanel lines={run.lines} /></Card>
      <Card title="Inbox contacts">
        <DataTable columns={columns} rows={rows} empty="No Gmail contacts yet" />
      </Card>
    </>
  );
}
