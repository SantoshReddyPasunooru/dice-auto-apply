import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { CompanyWorkflowPanel } from '../components/features/CompanyWorkflowPanel';
import { ExperienceFilter } from '../components/features/ExperienceFilter';
import { RunControls } from '../components/features/RunControls';
import { Button } from '../components/ui/Button';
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
  { key: 'company', label: 'Company' },
  { key: 'title', label: 'Role' },
  { key: 'location', label: 'Location' },
  { key: 'ats', label: 'ATS' },
  { key: 'status', label: 'Status' },
];

export function CompaniesPage() {
  const { email } = useProfile();
  const run = useRun('companies_apply');
  const [companies, setCompanies] = useState([]);
  const [workflowCompanies, setWorkflowCompanies] = useState([]);
  const [groups, setGroups] = useState({});
  const [selected, setSelected] = useState([]);
  const [location, setLocation] = useState('');
  const [date, setDate] = useState('');
  const [keywords, setKeywords] = useState('software engineer, python, java');
  const [allRoles, setAllRoles] = useState(false);
  const [eligibility, setEligibility] = useState({ levels: DEFAULT_LEVELS, maxYears: 4 });
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState(null);
  const [detailCompany, setDetailCompany] = useState('');

  function loadJobs() {
    api.get('/api/company-jobs?limit=500').then(setRows).catch(() => setRows([]));
    api.get('/api/stats').then(setStats).catch(() => {});
  }

  useEffect(() => {
    api.get('/api/companies').then(setCompanies).catch(() => setCompanies([]));
    api.get('/api/company-workflows').then(setWorkflowCompanies).catch(() => setWorkflowCompanies([]));
    api.get('/api/company-groups').then(setGroups).catch(() => setGroups({}));
    loadJobs();
  }, [email]);

  function toggle(name) {
    setSelected((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name]);
  }

  function payload(login = false) {
    return {
      companies: selected,
      location,
      date,
      keywords: allRoles ? '' : keywords,
      all_roles: allRoles,
      experience_levels: eligibility.levels,
      max_required_years: eligibility.maxYears,
      login,
    };
  }

  return (
    <>
      <PageHeader title="Companies Apply" />
      <Card title="Companies">
        <div className="row">
          {Object.keys(groups).map((name) => (
            <Button key={name} variant="ghost" onClick={() => setSelected(groups[name].available || [])}>{name}</Button>
          ))}
          <Button variant="ghost" onClick={() => setSelected(companies)}>Select all</Button>
          <Button variant="ghost" onClick={() => setSelected([])}>Clear</Button>
        </div>
        <div className="company-list">
          {[...new Set([...companies, ...workflowCompanies])].sort((a, b) => a.localeCompare(b)).map((name) => (
            <label key={name} className={`check company-pick ${detailCompany === name ? 'is-open' : ''}`}>
              <input type="checkbox" checked={selected.includes(name)} onChange={() => toggle(name)} />
              <button type="button" className="company-name" onClick={() => setDetailCompany(name)}>{name}</button>
            </label>
          ))}
        </div>
        <div className="form-grid">
          <Field label="Location"><input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="remote, austin" /></Field>
          <Field label="Date posted">
            <select value={date} onChange={(event) => setDate(event.target.value)}>
              <option value="">Any time</option>
              <option value="1">Today</option>
              <option value="7">Last 7 days</option>
              <option value="14">Last 14 days</option>
              <option value="30">Last 30 days</option>
            </select>
          </Field>
          <Field label="Keywords"><input value={keywords} onChange={(event) => setKeywords(event.target.value)} disabled={allRoles} /></Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={allRoles} onChange={(event) => setAllRoles(event.target.checked)} />
          Apply all eligible roles
        </label>
        <ExperienceFilter levels={eligibility.levels} maxYears={eligibility.maxYears} onChange={setEligibility} />
      </Card>
      <RunControls
        running={run.running}
        onStart={() => run.start(payload(false))}
        onStop={run.stop}
        onConnect={() => run.start(payload(true))}
        connectLabel="Connect selected Workday"
      />
      {run.error ? <p className="error-banner">{run.error}</p> : null}
      {detailCompany ? <CompanyWorkflowPanel company={detailCompany} /> : null}
      <Card title="Stats">
        <div className="feature-row"><span>Applied</span><strong>{stats?.company_applied ?? '—'}</strong></div>
        <div className="feature-row"><span>Errors</span><strong>{stats?.company_errors ?? '—'}</strong></div>
      </Card>
      <Card title="Live log"><LogPanel lines={run.lines} /></Card>
      <Card title="Applied jobs">
        <Button variant="ghost" onClick={loadJobs}>Refresh</Button>
        <DataTable columns={columns} rows={rows} empty="No company applications yet" />
      </Card>
    </>
  );
}
