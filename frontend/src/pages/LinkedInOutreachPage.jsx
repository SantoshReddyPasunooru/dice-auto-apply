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
  { key: 'date', label: 'Date' },
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'company', label: 'Company' },
  { key: 'status', label: 'Status' },
];

export function LinkedInOutreachPage() {
  const { email } = useProfile();
  const run = useRun('linkedin_outreach');
  const [keywords, setKeywords] = useState('gen ai');
  const [roles, setRoles] = useState('Software Engineer, Gen AI Engineer');
  const [date, setDate] = useState('past-week');
  const [jobTypes, setJobTypes] = useState('OPT W2 C2C');
  const [eligibility, setEligibility] = useState({ levels: DEFAULT_LEVELS, maxYears: 4 });
  const [rows, setRows] = useState([]);

  useEffect(() => {
    api.get('/api/linkedin-config').then((config) => {
      if (config.keywords) setKeywords(config.keywords);
      if (config.target_roles) setRoles(config.target_roles);
      if (config.date) setDate(config.date);
      if (config.job_types) setJobTypes(config.job_types.join(' '));
      if (config.experience_levels?.length) {
        setEligibility((current) => ({ ...current, levels: config.experience_levels }));
      }
    }).catch(() => {});
    api.get('/api/recruiters?src=linkedin&limit=500').then(setRows).catch(() => setRows([]));
  }, [email]);

  function payload() {
    return {
      keywords,
      date,
      job_types: jobTypes.split(/\s+/).filter(Boolean),
      target_roles: roles.split(',').map((item) => item.trim()).filter(Boolean),
      experience_levels: eligibility.levels,
    };
  }

  return (
    <>
      <PageHeader title="LinkedIn Outreach" />
      <Card title="Search">
        <div className="form-grid">
          <Field label="Keywords"><input value={keywords} onChange={(event) => setKeywords(event.target.value)} /></Field>
          <Field label="Target roles"><input value={roles} onChange={(event) => setRoles(event.target.value)} /></Field>
          <Field label="Job types"><input value={jobTypes} onChange={(event) => setJobTypes(event.target.value)} /></Field>
          <Field label="Date">
            <select value={date} onChange={(event) => setDate(event.target.value)}>
              <option value="past-week">Past week</option>
              <option value="past-month">Past month</option>
              <option value="">Any time</option>
            </select>
          </Field>
        </div>
        <ExperienceFilter {...eligibility} maxYears={eligibility.maxYears} levels={eligibility.levels} onChange={setEligibility} />
      </Card>
      <RunControls
        running={run.running}
        onStart={() => run.start(payload())}
        onStop={run.stop}
        onConnect={() => run.start({ login: true })}
        connectLabel="Connect LinkedIn"
      />
      {run.error ? <p className="error-banner">{run.error}</p> : null}
      <Card title="Live log"><LogPanel lines={run.lines} /></Card>
      <Card title="Recruiters contacted">
        <DataTable columns={columns} rows={rows} empty="No LinkedIn recruiters yet" />
      </Card>
    </>
  );
}
