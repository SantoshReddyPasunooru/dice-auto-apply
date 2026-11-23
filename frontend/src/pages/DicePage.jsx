import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { DiceSessionPipe } from '../components/features/DiceSessionPipe';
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
  { key: 'title', label: 'Role' },
  { key: 'company', label: 'Company' },
  { key: 'status', label: 'Status' },
];

export function DicePage() {
  const { email, profile } = useProfile();
  const run = useRun('dice_apply');
  const [query, setQuery] = useState('gen ai');
  const [date, setDate] = useState('ONE');
  const [easyApply, setEasyApply] = useState(true);
  const [exclude, setExclude] = useState('');
  const [workTypes, setWorkTypes] = useState(['remote', 'hybrid', 'onsite']);
  const [minRelevance, setMinRelevance] = useState(0.55);
  const [targetRoles, setTargetRoles] = useState('');
  const [eligibility, setEligibility] = useState({ levels: DEFAULT_LEVELS, maxYears: 6 });

  function toggleWorkType(value) {
    setWorkTypes((current) => (
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    ));
  }
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState(null);

  function loadJobs() {
    api.get('/api/jobs?limit=200').then(setRows).catch(() => setRows([]));
    api.get('/api/stats').then(setStats).catch(() => {});
  }

  useEffect(() => { loadJobs(); }, [email]);

  useEffect(() => {
    if (profile?.years_experience == null || profile.years_experience === '') return;
    const floor = Math.max(0, Number(profile.years_experience) + 2);
    setEligibility((current) => (
      current.maxYears < floor ? { ...current, maxYears: floor } : current
    ));
  }, [profile?.years_experience]);

  return (
    <>
      <PageHeader title="Dice Apply" />
      <DiceSessionPipe />
      <Card title="Search settings">
        <div className="form-grid">
          <Field label="Keywords (comma-separated phrases)"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="gen ai, llm engineer" /></Field>
          <Field label="Exclude words"><input value={exclude} onChange={(event) => setExclude(event.target.value)} placeholder="ios, pega, sap" /></Field>
          <Field label="Target roles"><input value={targetRoles} onChange={(event) => setTargetRoles(event.target.value)} placeholder="GenAI engineer, RAG, LLM applications" /></Field>
          <Field label="Posted date">
            <select value={date} onChange={(event) => setDate(event.target.value)}>
              <option value="ONE">Today</option>
              <option value="THREE">Last 3 days</option>
              <option value="SEVEN">Last 7 days</option>
              <option value="THIRTY">Last 30 days</option>
              <option value="">Any time</option>
            </select>
          </Field>
          <Field label="Easy Apply">
            <select value={String(easyApply)} onChange={(event) => setEasyApply(event.target.value === 'true')}>
              <option value="true">Easy Apply only</option>
              <option value="false">All jobs</option>
            </select>
          </Field>
        </div>
        <div className="level-filter">
          {[['remote', 'Remote'], ['hybrid', 'Hybrid'], ['onsite', 'Onsite']].map(([value, label]) => (
            <label key={value} className="check">
              <input type="checkbox" checked={workTypes.includes(value)} onChange={() => toggleWorkType(value)} />
              {label}
            </label>
          ))}
        </div>
        <Field label={`Relevance ${Number(minRelevance).toFixed(2)}`}>
          <input type="range" min="0" max="1" step="0.05" value={minRelevance} onChange={(event) => setMinRelevance(Number(event.target.value))} />
        </Field>
        <ExperienceFilter levels={eligibility.levels} maxYears={eligibility.maxYears} onChange={setEligibility} />
      </Card>
      <RunControls
        running={run.running}
        onStart={() => run.start({
          query,
          date,
          easy_apply: easyApply,
          experience_levels: eligibility.levels,
          max_required_years: eligibility.maxYears,
          exclude,
          work_types: workTypes,
          min_relevance: minRelevance,
          target_roles: targetRoles,
        })}
        onStop={run.stop}
        onConnect={() => run.start({ login: true })}
        connectLabel="Connect Dice"
      />
      {run.error ? <p className="error-banner">{run.error}</p> : null}
      <Card title="Stats">
        <div className="feature-row"><span>Applied</span><strong>{stats?.dice_applied ?? '—'}</strong></div>
        <div className="feature-row"><span>Errors</span><strong>{stats?.dice_errors ?? '—'}</strong></div>
      </Card>
      <Card title="Live log"><LogPanel lines={run.lines} /></Card>
      <Card title="Applied jobs">
        <button className="btn btn-ghost" type="button" onClick={loadJobs}>Refresh</button>
        <DataTable columns={columns} rows={rows} empty="No Dice applications yet" />
      </Card>
    </>
  );
}
