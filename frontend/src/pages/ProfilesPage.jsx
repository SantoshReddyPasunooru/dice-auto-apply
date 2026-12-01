import { StrictProfileReadiness } from '../components/StrictProfileReadiness';
import { ApplicationPassword } from '../components/ApplicationPassword';
import { ChromeSetup } from '../components/ChromeSetup';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { jobLabel } from '../lib/jobLinks';
import { api } from '../api/client';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { PageHeader } from '../components/ui/PageHeader';
import { Section } from '../components/ui/Section';
import { useProfile } from '../context/ProfileContext';

const PASSPORT_TEXT = [
  ['name', 'Full name'],
  ['preferred_name', 'Preferred name'],
  ['phone', 'Phone'],
  ['linkedin_url', 'LinkedIn'],
  ['country', 'Country'],
  ['location', 'Location'],
  ['work_auth', 'Work authorization'],
  ['current_title', 'Current title'],
  ['years_experience', 'Years of experience'],
  ['expected_salary', 'Expected salary'],
  ['how_did_you_hear', 'How you heard about jobs'],
  ['available_to_start', 'Available to start'],
];

const PASSPORT_SELECTS = {
  work_eligible: ['Yes', 'No'],
  needs_sponsorship: ['true', 'false'],
  open_to_relocation: ['true', 'false'],
  over_18: ['Yes', 'No'],
  non_compete: ['No', 'Yes'],
};

const EEO_TEXT = [
  ['gender', 'Gender'],
  ['hispanic', 'Hispanic / Latino'],
  ['veteran_status', 'Veteran status'],
  ['disability_status', 'Disability status'],
  ['race', 'Race / ethnicity'],
];

const DETAIL_TEXT = [
  ['address_line1', 'Address'],
  ['postal_code', 'Postal code'],
  ['visa_expiry', 'Visa / EAD expiry'],
  ['current_company', 'Current company'],
  ['max_required_years', 'Maximum required experience'],
  ['skills', 'Skills'],
  ['school', 'School'],
  ['degree', 'Degree'],
  ['field_of_study', 'Field of study'],
  ['graduation_year', 'Graduation year'],
  ['github_url', 'GitHub URL'],
  ['website_url', 'Portfolio'],
];

const DETAIL_SELECTS = {
  currently_employed: ['false', 'true'],
  preferred_work: ['Any', 'Remote', 'Onsite', 'Hybrid'],
  w2_c2c: ['W2', 'C2C', 'Both'],
};

// Same fields as PASSPORT_TEXT/PASSPORT_SELECTS/DETAIL_TEXT/DETAIL_SELECTS above,
// grouped into collapsible bars for display. Options are read from those objects
// so there is one source of truth for select choices.
const FIELD_SECTIONS = [
  {
    title: 'Personal information',
    text: [
      ['name', 'Full name'],
      ['preferred_name', 'Preferred name'],
      ['phone', 'Phone'],
      ['linkedin_url', 'LinkedIn'],
      ['country', 'Country'],
      ['location', 'Location'],
      ['github_url', 'GitHub URL'],
      ['website_url', 'Portfolio'],
    ],
  },
  {
    title: 'Address',
    text: [
      ['address_line1', 'Address'],
      ['postal_code', 'Postal code'],
    ],
  },
  {
    title: 'Work eligibility',
    text: [
      ['work_auth', 'Work authorization'],
      ['visa_expiry', 'Visa / EAD expiry'],
    ],
    selectSource: 'passport',
    selectKeys: ['work_eligible', 'needs_sponsorship', 'open_to_relocation', 'over_18', 'non_compete'],
  },
  {
    title: 'Experience',
    text: [
      ['current_title', 'Current title'],
      ['years_experience', 'Years of experience'],
      ['current_company', 'Current company'],
      ['max_required_years', 'Maximum required experience'],
      ['skills', 'Skills'],
    ],
    selectSource: 'detail',
    selectKeys: ['currently_employed', 'preferred_work', 'w2_c2c'],
  },
  {
    title: 'Education',
    text: [
      ['school', 'School'],
      ['degree', 'Degree'],
      ['field_of_study', 'Field of study'],
      ['graduation_year', 'Graduation year'],
    ],
  },
  {
    title: 'Job preferences',
    text: [
      ['expected_salary', 'Expected salary'],
      ['how_did_you_hear', 'How you heard about jobs'],
      ['available_to_start', 'Available to start'],
    ],
  },
];

const DOCUMENT_KINDS = [
  ['visa', 'Visa'],
  ['ead', 'EAD card'],
  ['driver_license', 'Driver license'],
  ['passport', 'Passport'],
  ['other', 'Other'],
];

function withEmail(path, email) {
  if (!email) return path;
  const joiner = path.includes('?') ? '&' : '?';
  return `${path}${joiner}email=${encodeURIComponent(email)}`;
}

function customerPath(email) {
  return `/profiles/${encodeURIComponent(email)}`;
}

function hasResume(person) {
  return !(person?.passport?.missing || []).includes('default_resume');
}

function confirmRemove(person) {
  const name = person?.name || person?.email || 'this customer';
  return window.confirm(`Remove ${name}? This cannot be undone.`);
}

export function CustomerDirectory() {
  const { isAdmin, refresh, customers, selectProfile, selectedProfile } = useProfile();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [message, setMessage] = useState('');

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return customers;
    return customers.filter((person) => {
      const hay = `${person.name || ''} ${person.email || ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [customers, query]);

  async function addCustomer(event) {
    event.preventDefault();
    setMessage('');
    try {
      const created = await api.post('/api/profiles', { name: addName, email: addEmail });
      setAddName('');
      setAddEmail('');
      await refresh();
      selectProfile(created.email);
      navigate(customerPath(created.email));
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function removeCustomer(person) {
    if (!confirmRemove(person)) return;
    setMessage('');
    try {
      await api.delete(withEmail('/api/profile', person.email));
      if (selectedProfile?.email === person.email) selectProfile('');
      await refresh();
      setMessage(`${person.name || person.email} was removed.`);
    } catch (err) {
      setMessage(err.message);
    }
  }

  return (
    <>
      <PageHeader
        title="Customers"
        badge={<span className="muted">{customers.length} customer{customers.length === 1 ? '' : 's'}</span>}
      />
      <p className="muted home-lead">These people hired you. Edit one to finish their Core Profile. Delete removes them after you confirm. You do not apply as yourself.</p>

      {isAdmin ? (
        <Card title="Add customer">
          <form className="add-profile" onSubmit={addCustomer}>
            <Field label="Name">
              <input value={addName} onChange={(event) => setAddName(event.target.value)} placeholder="Ada Lovelace" />
            </Field>
            <Field label="Email">
              <input type="email" value={addEmail} onChange={(event) => setAddEmail(event.target.value)} placeholder="ada@example.com" />
            </Field>
            <Button type="submit">Add customer</Button>
          </form>
          {message ? <p className="muted">{message}</p> : null}
        </Card>
      ) : null}

      <Card title="All customers">
        <Field label="Search">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or email" />
        </Field>
        {visible.length ? (
          <div className="table-wrap">
            <table className="customer-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Core Profile</th>
                  <th>Resume</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((person) => {
                  const score = person.passport || {};
                  return (
                    <tr key={person.email}>
                      <td><strong>{person.name || person.email}</strong></td>
                      <td className="muted">{person.email}</td>
                      <td>
                        <Badge tone={score.ready ? 'connected' : 'paused'}>
                          {score.ready ? (score.label || 'Core profile 20/20') : 'Finish Profile'}
                        </Badge>
                      </td>
                      <td>{hasResume(person) ? 'Ready' : 'Missing'}</td>
                      <td>
                        <div className="customer-actions">
                          <Link className="btn btn-ghost" to={customerPath(person.email)} onClick={() => selectProfile(person.email)}>
                            Edit
                          </Link>
                          {isAdmin ? (
                            <Button variant="danger" onClick={() => removeCustomer(person)}>Delete</Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">{query ? 'No customers match that search.' : 'Add a customer to start. Name and email are enough.'}</p>
        )}
        {message ? <p className="muted">{message}</p> : null}
      </Card>
    </>
  );
}

export function CustomerDetail() {
  const { email: rawEmail } = useParams();
  const email = decodeURIComponent(rawEmail || '').trim().toLowerCase();
  const [searchParams] = useSearchParams();
  const jobUrl = searchParams.get('job') || '';
  // Arriving with a job link means something about that job needs attention here --
  // show it immediately instead of hiding the one relevant panel behind an extra click.
  const [showJobTools, setShowJobTools] = useState(Boolean(jobUrl));
  const { refresh, selectProfile, customers, user, isAdmin } = useProfile();
  const navigate = useNavigate();
  const location = useLocation();
  const known = customers.find((row) => row.email === email);
  const [form, setForm] = useState(known || { email });
  const [resumes, setResumes] = useState({ files: [], default: '' });
  const [docKind, setDocKind] = useState('visa');
  const [message, setMessage] = useState('');
  const [jobGaps, setJobGaps] = useState(null);
  const [jobAnswers, setJobAnswers] = useState({});
  const [filling, setFilling] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [checkingJd, setCheckingJd] = useState(false);
  const [savingJd, setSavingJd] = useState(false);
  const [jdDraft, setJdDraft] = useState('');
  const [resumeAts, setResumeAts] = useState(null);
  const [thisJobStatus, setThisJobStatus] = useState('');
  const [jdOpen, setJdOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [resumeChanges, setResumeChanges] = useState([]);
  const [optimizeRan, setOptimizeRan] = useState(false);
  const [relevanceScore, setRelevanceScore] = useState(null);
  const [jobRejected, setJobRejected] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  async function loadJobGaps(personEmail, url) {
    if (!personEmail || !url) {
      setJobGaps(null);
      setJobAnswers({});
      return;
    }
    const data = await api.get(`/api/job-picks/gaps?url=${encodeURIComponent(url)}&email=${encodeURIComponent(personEmail)}`);
    setJobGaps(data);
    if (data.rejected) {
      setJobRejected(true);
      setRejectionReason(data.rejection_reason || '');
    }
    const next = {};
    for (const row of data.missing || []) {
      if (row.kind === 'answer') next[row.label] = '';
    }
    setJobAnswers(next);
    return data;
  }

  async function loadResumeAts(personEmail, url) {
    if (!personEmail || !url) {
      setResumeAts(null);
      setRelevanceScore(null);
      setJobRejected(false);
      setRejectionReason('');
      return null;
    }
    try {
      const data = await api.get(`/api/profile/job-resume?url=${encodeURIComponent(url)}&email=${encodeURIComponent(personEmail)}`);
      setResumeAts(data);
      if (data.relevance_score != null) setRelevanceScore(data.relevance_score);
      if (data.rejected) {
        setJobRejected(true);
        setRejectionReason(data.rejection_reason || '');
      } else {
        setJobRejected(false);
        setRejectionReason('');
      }
      return data;
    } catch (err) {
      const failed = { ats: null, warning: err.message || 'Could not read this job. Check this job again or paste the job description.' };
      setResumeAts(failed);
      return failed;
    }
  }

  async function checkJobDescription(personEmail, url) {
    if (!personEmail || !url || checkingJd) return;
    setCheckingJd(true);
    try {
      await api.post('/api/job-picks/read', { url, force: true });
      await loadJobGaps(personEmail, url);
      const ats = await loadResumeAts(personEmail, url);
      setJdDraft(ats?.description || '');
    } catch (err) {
      setResumeAts((current) => ({
        ats: current?.ats ?? null,
        has_resume: current?.has_resume,
        has_jd: false,
        prepared_path: current?.prepared_path || '',
        warning: err.message || 'Could not read this job. Check this job again or paste the job description.',
      }));
    } finally {
      setCheckingJd(false);
    }
  }

  useEffect(() => {
    if (!email || (isAdmin && user?.email === email)) return;
    let ignore = false;
    setForm(customers.find((row) => row.email === email) || { email });
    Promise.all([
      api.get(withEmail('/api/profile', email)),
      api.get(withEmail('/api/resumes', email)),
    ]).then(([profile, files]) => {
      if (!ignore) { setForm(profile); setResumes(files); }
    }).catch((error) => { if (!ignore) setMessage(error.message); });
    return () => { ignore = true; };
  }, [email]);

  useEffect(() => {
    if (!email || !jobUrl || !showJobTools) return;
    let ignore = false;
    loadJobGaps(email, jobUrl).catch((error) => { if (!ignore) setThisJobStatus(error.message); });
    loadResumeAts(email, jobUrl).then((data) => { if (!ignore) setJdDraft(data?.description || ''); });
    return () => { ignore = true; };
  }, [email, jobUrl, showJobTools]);

  if (user?.role === 'admin' && user.email === email) {
    return <NavigateHome />;
  }

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function fillWithAi() {
    if (!email || !jobUrl || filling) return;
    setFilling(true);
    setMessage('');
    try {
      const data = await api.post('/api/profile/job-answers/fill', { url: jobUrl, email });
      applyProposedAnswers(jobGaps?.missing || [], data.answers || {}, setForm, setJobAnswers);
      setMessage(data.warning || '');
    } catch (err) {
      setMessage(err.message || 'Could not fill these answers. Try Fill with AI again.');
    } finally {
      setFilling(false);
    }
  }

  async function saveJobDescription() {
    if (!email || !jobUrl || savingJd || checkingJd) return;
    setSavingJd(true);
    setThisJobStatus('');
    try {
      const saved = await api.post('/api/profile/job-resume/description', { url: jobUrl, description: jdDraft });
      setJdDraft(saved.description || jdDraft);
      await loadJobGaps(email, jobUrl);
      const ats = await loadResumeAts(email, jobUrl);
      setThisJobStatus(ats?.has_jd ? '' : 'Paste the job description first.');
    } catch (err) {
      setThisJobStatus(err.message || 'Paste the job description first.');
    } finally {
      setSavingJd(false);
    }
  }

  async function openNewResume() {
    if (!email || !jobUrl || !resumeAts?.prepared_path) return;
    try {
      await api.post('/api/profile/job-resume/open', { url: jobUrl, email });
    } catch (err) {
      setThisJobStatus(err.message || 'Could not open the new resume.');
    }
  }

  async function undoRejection() {
    try {
      await api.delete('/api/profile/job-resume/reject', { url: jobUrl, email });
      setJobRejected(false);
      setRejectionReason('');
      await loadJobGaps(email, jobUrl);
    } catch (err) {
      setThisJobStatus(err.message || 'Could not undo rejection.');
    }
  }

  async function optimizeResume() {
    if (!email || !jobUrl || optimizing || filling) return;
    setOptimizing(true);
    setThisJobStatus('Creating the new resume. This can take a minute.');
    try {
      const data = await api.postProgress('/api/profile/job-resume/optimize', { url: jobUrl, email }, (event) => {
        if (event.status === 'saving') setThisJobStatus('Saving the file on your Desktop…');
      });
      setResumeAts((current) => ({
        ...current,
        ats: data.ats_after,
        ats_before: data.ats_before,
        has_resume: true,
        has_jd: true,
        warning: '',
        description: current?.description || jdDraft,
        prepared_path: data.resume_path || current?.prepared_path || '',
      }));
      setResumeChanges(data.changes || []);
      setOptimizeRan(true);
      setDiffOpen(true);
      setThisJobStatus(data.message || 'Resume saved on your Desktop.');
    } catch (err) {
      setThisJobStatus(err.message || 'Could not create the new resume. Try Optimize resume again.');
    } finally {
      setOptimizing(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    setMessage('');
    try {
      const { passport, id, profile_uid, documents, ...data } = form;
      const extraAnswers = Object.entries(jobAnswers)
        .map(([label, value]) => ({ label, value }))
        .filter((row) => String(row.value || '').trim());
      const saved = await api.post(withEmail('/api/profile', email), {
        ...data,
        email: form.email || email,
        job_answers: extraAnswers,
      });
      setForm(saved);
      await refresh();
      if (saved.email && saved.email !== email) {
        selectProfile(saved.email);
        navigate(
          jobUrl ? `${customerPath(saved.email)}?job=${encodeURIComponent(jobUrl)}` : customerPath(saved.email),
          { replace: true, state: { notice: 'Profile saved' } },
        );
      } else {
        setMessage('Customer profile saved. These details are reused for every job.');
        if (showJobTools && jobUrl) {
          loadJobGaps(saved.email || email, jobUrl).catch((error) => setThisJobStatus(error.message));
          loadResumeAts(saved.email || email, jobUrl);
        }
      }
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function upload(event) {
    const files = event.target.files;
    if (!files?.length || !email) return;
    const body = new FormData();
    for (const file of files) body.append('resumes', file);
    body.append('set_default', 'true');
    body.append('email', email);
    try {
      await api.postForm(withEmail('/api/resumes/upload', email), body);
      setResumes(await api.get(withEmail('/api/resumes', email)));
      setForm(await api.get(withEmail('/api/profile', email)));
      if (jobUrl) await loadJobGaps(email, jobUrl);
      setMessage('Resumes uploaded');
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function chooseDefault(filename) {
    await api.post(withEmail('/api/resumes/default', email), { filename, email });
    setResumes(await api.get(withEmail('/api/resumes', email)));
    setForm(await api.get(withEmail('/api/profile', email)));
    if (jobUrl) await loadJobGaps(email, jobUrl);
  }

  async function uploadDocument(event) {
    const files = event.target.files;
    if (!files?.length || !email) return;
    const body = new FormData();
    for (const file of files) body.append('documents', file);
    body.append('kind', docKind);
    body.append('email', email);
    try {
      await api.postForm(withEmail('/api/documents/upload', email), body);
      setForm(await api.get(withEmail('/api/profile', email)));
      setMessage('Document uploaded');
    } catch (err) {
      setMessage(err.message);
    }
    event.target.value = '';
  }

  async function removeUploadedDocument(filename) {
    try {
      await api.delete(withEmail(`/api/documents?filename=${encodeURIComponent(filename)}`, email));
      setForm(await api.get(withEmail('/api/profile', email)));
      setMessage('Document removed');
    } catch (err) {
      setMessage(err.message);
    }
  }

  const person = customers.find((row) => row.email === email);
  const title = form.name || person?.name || email || 'Customer';

  async function removeCustomer() {
    if (!confirmRemove({ name: form.name || person?.name, email })) return;
    setMessage('');
    try {
      await api.delete(withEmail('/api/profile', email));
      selectProfile('');
      await refresh();
      navigate('/profiles');
    } catch (err) {
      setMessage(err.message);
    }
  }
  const passport = form.passport || {};
  const missingWords = passport.missing_words
    || (passport.missing || []).map((key) => String(key).replaceAll('_', ' '));

  function isEmpty(value) {
    return value === undefined || value === null || String(value).trim() === '';
  }

  // Mirrors applyPassport.js's PASSPORT_REQUIRED on the backend (minus email/default_resume,
  // tracked separately below) so a bar's status reflects the live typed values, not the stale
  // "missing" snapshot from the last profile load.
  const REQUIRED_KEYS = new Set([
    'name', 'phone', 'linkedin_url', 'country', 'location',
    'work_eligible', 'needs_sponsorship', 'work_auth', 'current_title', 'years_experience',
    'expected_salary', 'how_did_you_hear', 'available_to_start', 'open_to_relocation', 'over_18', 'non_compete',
  ]);

  function fieldIsFilled(key) {
    if (PASSPORT_SELECTS[key]) return Boolean(selectValue(form[key], PASSPORT_SELECTS[key]));
    if (DETAIL_SELECTS[key]) return true; // always has a default selected option
    return !isEmpty(form[key]);
  }

  function jobGapRowFilled(row) {
    if (row.kind === 'profile' && row.field) return fieldIsFilled(row.field);
    return !isEmpty(jobAnswers[row.label]);
  }

  const ATTENTION_FLAG = <span className="section-flag">Needs attention</span>;
  const COMPLETE_FLAG = <span className="section-flag-ok">Complete</span>;

  // A bar turns red while anything tracked in it is still empty, blue once everything tracked
  // is filled in, or shows no flag at all when it has nothing required or job-specific to track.
  function sectionFlag(keys, gapRows = []) {
    const tracked = keys.filter((key) => REQUIRED_KEYS.has(key));
    if (!tracked.length && !gapRows.length) return { defaultOpen: false, subtitle: null };
    const complete = tracked.every(fieldIsFilled) && gapRows.every(jobGapRowFilled);
    return complete
      ? { defaultOpen: false, subtitle: COMPLETE_FLAG }
      : { defaultOpen: true, subtitle: ATTENTION_FLAG };
  }

  const chromeIncomplete = form.chrome_profile !== 'Customer automation';
  const resumeIncomplete = !resumes.default;

  // This job's own missing questions are folded into the matching section below
  // instead of dumped in one long list, so there is one place to look per topic.
  const jobGapsBySection = {};
  for (const row of (jobGaps?.missing || [])) {
    if (row.kind === 'resume') continue;
    const label = String(row.label || '').toLowerCase();
    // Short field-style labels ("Company name", "Title") match by keyword; long sentence-style
    // questions ("Are you a current government official...") often share those same words but
    // are one-off compliance questions, so they fall through to the Job preferences catch-all.
    const isFieldLabel = label.length <= 40;
    let section = 'Job preferences';
    if (isFieldLabel && /school|degree|discipline|field of study|major|university|college|graduat/.test(label)) section = 'Education';
    else if (isFieldLabel && /company|employer|job title|\btitle\b|position|start date|end date|\bmonth\b|\byear\b/.test(label)) section = 'Experience';
    else if (isFieldLabel && /street|city|state|zip|postal|address/.test(label)) section = 'Address';
    else if (isFieldLabel && /sponsor|visa|work auth|eligib|relocat|non-compete|18 years|citizen/.test(label)) section = 'Work eligibility';
    else if (isFieldLabel && /phone|email|linkedin|github|portfolio|website|^name$/.test(label)) section = 'Personal information';
    (jobGapsBySection[section] ||= []).push(row);
  }
  function jobGapFieldsFor(sectionTitle) {
    return (jobGapsBySection[sectionTitle] || []).map((row) => (
      <JobMissingField key={row.label} row={row} form={form} setField={setField} jobAnswers={jobAnswers} setJobAnswers={setJobAnswers} />
    ));
  }

  return (
    <>
      <PageHeader title={title} />
      <p className="back-row">
        {jobUrl ? (
          <Link className="btn" to={`/companies/customers?url=${encodeURIComponent(jobUrl)}`}>Back to this job</Link>
        ) : null}
        <Link to="/profiles">All customers</Link>
      </p>

      <p className="muted">This is the customer’s permanent profile. Saved details are available for all jobs. Update any value below and Save profile to replace the old value.</p>
      {jobUrl && <Button type="button" onClick={() => setShowJobTools((previous) => !previous)}>{showJobTools ? 'Hide optional job tools' : 'Show optional tools for the selected job'}</Button>}
      <form onSubmit={save}>
        {jobUrl && showJobTools ? (
          <Card title="This job" className="this-job">
            {/* Header: title as hyperlink · status · ATS — all on one line */}
            <div className="this-job-header">
              <a href={jobGaps?.job?.url || jobUrl} target="_blank" rel="noreferrer" className="this-job-title">
                {jobLabel(jobGaps?.job) || "This job"}
              </a>
              {!jobGaps
                ? <span className="muted">· Loading…</span>
                : jobGaps.eligible
                  ? <span className="muted">· Ready</span>
                  : <span className="muted">· Review answers</span>}
              {checkingJd
                ? <span className="muted">· Checking…</span>
                : resumeAts?.ats != null
                  ? <strong className="this-job-ats">ATS {resumeAts.ats}%{resumeAts.ats_before != null ? ` ← ${resumeAts.ats_before}%` : ''}</strong>
                  : resumeAts?.warning
                    ? <span className="muted">· {resumeAts.warning}</span>
                    : null}
              {relevanceScore != null && (
                <span className={relevanceScore < 25 ? 'relevance-low' : 'relevance-ok'}>
                  · Fit {relevanceScore}%
                </span>
              )}
            </div>

            {/* Rejection banner */}
            {jobRejected && (
              <div className="rejection-banner">
                <span>⚠ Role mismatch — {rejectionReason || 'This role does not match the resume.'}</span>
                <button type="button" className="btn-ghost" onClick={undoRejection}>Undo</button>
              </div>
            )}

            {/* JD toggle */}
            {!checkingJd && (
              <button type="button" className="this-job-toggle" onClick={() => setJdOpen((v) => !v)}>
                {jdOpen ? '▲' : '▼'} Job description
              </button>
            )}

            {/* JD section (collapsible) */}
            {!checkingJd && jdOpen && (
              <div className="this-job-jd">
                <textarea
                  rows={6}
                  value={jdDraft}
                  onChange={(event) => setJdDraft(event.target.value)}
                  disabled={savingJd || optimizing}
                  placeholder="Paste the job description here if Chrome could not read it."
                />
                {String(jdDraft || '').trim() && (
                  <p className="muted">Add a few sentences if needed, then Save job description.</p>
                )}
              </div>
            )}

            {/* Actions row: status + all buttons inline */}
            <div className="this-job-actions">
              {thisJobStatus && <span className="muted this-job-status">{thisJobStatus}</span>}
              {fillableMissing(jobGaps).length ? (
                <>
                  <Button type="button" onClick={fillWithAi} disabled={filling || optimizing || checkingJd || savingJd}>
                    {filling ? 'Filling…' : 'Fill with AI'}
                  </Button>
                  <Button type="submit" disabled={filling || optimizing || checkingJd || savingJd}>Save</Button>
                </>
              ) : null}
              {!checkingJd && (
                <>
                  {!resumeAts?.has_jd && (
                    <Button type="button" variant="ghost" onClick={() => checkJobDescription(email, jobUrl)} disabled={savingJd || optimizing}>
                      Check again
                    </Button>
                  )}
                  <Button type="button" onClick={saveJobDescription} disabled={savingJd || optimizing}>
                    {savingJd ? 'Saving…' : 'Save JD'}
                  </Button>
                </>
              )}
              <Button
                type="button"
                onClick={optimizeResume}
                disabled={optimizing || filling || checkingJd || savingJd || !resumeAts?.has_resume || !resumeAts?.has_jd || jobRejected}
              >
                {optimizing ? 'Optimizing…' : 'Optimize resume'}
              </Button>
              {resumeAts?.prepared_path && (
                <Button type="button" variant="ghost" onClick={openNewResume} disabled={optimizing || savingJd}>
                  Open resume
                </Button>
              )}
            </div>

            {/* Diff toggle + grouped before/after view */}
            {optimizeRan && (
              <>
                <button type="button" className="this-job-toggle" onClick={() => setDiffOpen((v) => !v)}>
                  {diffOpen ? '▲' : '▼'} {resumeChanges.length} bullet{resumeChanges.length !== 1 ? 's' : ''} updated
                </button>
                {diffOpen && (
                  resumeChanges.length === 0
                    ? <p className="muted" style={{fontSize: '11px', margin: '4px 0'}}>No bullets were changed — resume already matched the job description.</p>
                    : (() => {
                        // Group changes by section + role + period header
                        const groups = [];
                        const keyOf = (c) => [c.section, c.role, c.period].filter(Boolean).join(' · ') || 'Other';
                        for (const c of resumeChanges) {
                          const key = keyOf(c);
                          const last = groups[groups.length - 1];
                          if (last && last.key === key) last.items.push(c);
                          else groups.push({ key, items: [c] });
                        }
                        return (
                          <div className="resume-diff-groups">
                            {groups.map((g) => (
                              <div key={g.key} className="resume-diff-group">
                                <div className="diff-section-header">{g.key}</div>
                                <div className="resume-diff-grid">
                                  <div className="resume-diff-col resume-diff-before">
                                    <div className="resume-diff-label">Before</div>
                                    {g.items.map((c, i) => (
                                      <div key={i} className="diff-bullet diff-bullet-old">{c.from}</div>
                                    ))}
                                  </div>
                                  <div className="resume-diff-col resume-diff-after">
                                    <div className="resume-diff-label">After</div>
                                    {g.items.map((c, i) => (
                                      <div key={i} className="diff-bullet diff-bullet-new">{c.to}</div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      })()
                )}
              </>
            )}


            {jobGaps && !jobGaps.eligible && (
              <p className="muted" style={{ fontSize: 12 }}>This job's own missing questions are marked below, in the matching section.</p>
            )}
          </Card>
        ) : null}
        <Card title="Core Profile">
          <div className="passport-score">
            <div className="passport-score-row">
              <Badge tone={passport.ready ? 'connected' : 'paused'}>
                {passport.label || 'Core profile 0/20'}
              </Badge>
              <Button type="button" variant="ghost" onClick={() => window.print()}>Print PDF</Button>
            </div>
            {passport.ready
              ? <p className="muted">Required answers are ready.</p>
              : (
                <p className="muted">
                  <strong>Finish Profile.</strong>
                  {' '}
                  Still needed:
                  {' '}
                  {missingWords.join(', ') || 'required profile fields'}
                  {missingWords.includes('default resume') ? '. Set a default resume below.' : '.'}
                </p>
              )}
          </div>

          {(() => {
            const gapRows = jobGapsBySection['Personal information'] || [];
            const { defaultOpen, subtitle } = sectionFlag(FIELD_SECTIONS[0].text.map(([key]) => key), gapRows);
            return (
              <Section title="Personal information" defaultOpen={defaultOpen} subtitle={subtitle}>
                <div className="form-grid">
                  <Field label="Email">
                    <input type="email" value={form.email || email} onChange={(event) => setField('email', event.target.value)} />
                  </Field>
                  {FIELD_SECTIONS[0].text.map(([key, label]) => (
                    <Field key={key} label={label}>
                      <input value={form[key] ?? ''} onChange={(event) => setField(key, event.target.value)} />
                    </Field>
                  ))}
                  {jobGapFieldsFor('Personal information')}
                </div>
              </Section>
            );
          })()}

          {FIELD_SECTIONS.slice(1).map((section) => {
            const selects = section.selectKeys?.map((key) => [
              key,
              section.selectSource === 'passport' ? PASSPORT_SELECTS[key] : DETAIL_SELECTS[key],
            ]) || [];
            const sectionJobGaps = jobGapFieldsFor(section.title);
            const gapRows = jobGapsBySection[section.title] || [];
            const { defaultOpen, subtitle } = sectionFlag([
              ...section.text.map(([key]) => key),
              ...(section.selectKeys || []),
            ], gapRows);
            return (
              <Section
                key={section.title}
                title={section.title}
                defaultOpen={defaultOpen}
                subtitle={subtitle}
              >
                <div className="form-grid">
                  {section.text.map(([key, label]) => (
                    <Field key={key} label={label}>
                      {key === 'skills'
                        ? <textarea rows="3" value={form[key] || ''} onChange={(event) => setField(key, event.target.value)} />
                        : <input value={form[key] ?? ''} onChange={(event) => setField(key, event.target.value)} />}
                    </Field>
                  ))}
                  {sectionJobGaps}
                  {selects.map(([key, options]) => (
                    <Field key={key} label={selectHeading(key)}>
                      {section.selectSource === 'passport' ? (
                        <select
                          value={selectValue(form[key], options)}
                          onChange={(event) => setField(key, parseSelect(event.target.value))}
                        >
                          <option value="">Select…</option>
                          {options.map((option) => (
                            <option key={option} value={option}>{selectLabel(key, option)}</option>
                          ))}
                        </select>
                      ) : (
                        <select
                          value={String(form[key] ?? options[0])}
                          onChange={(event) => setField(key, parseSelect(event.target.value))}
                        >
                          {options.map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                      )}
                    </Field>
                  ))}
                </div>
              </Section>
            );
          })}

          <Section title="EEO (optional)">
            <p className="muted">Stored so demographic questions stay in the 95%. Decline is fine.</p>
            <div className="form-grid">
              {EEO_TEXT.map(([key, label]) => (
                <Field key={key} label={label}>
                  <input value={form[key] || ''} onChange={(event) => setField(key, event.target.value)} />
                </Field>
              ))}
            </div>
          </Section>

          {isAdmin && (
            <Section
              title="Chrome & automation setup"
              defaultOpen={chromeIncomplete}
              subtitle={chromeIncomplete ? ATTENTION_FLAG : COMPLETE_FLAG}
            >
              <p>{form.chrome_profile === 'Customer automation' ? 'Dedicated customer Chrome assigned' : 'Dedicated Chrome setup required'}</p>
              <p className="muted">Sign in once in this customer’s dedicated Chrome window, then verify. Future applications reuse that profile. Existing personal Chrome profiles are never copied.</p>
              <StrictProfileReadiness email={email} jobUrl={jobUrl} editing form={form} setField={setField} />
              <ApplicationPassword email={email} />
              {jobUrl && <ApplicationPassword email={email} scope={(() => { try { return new URL(jobUrl).hostname; } catch { return 'default'; } })()} />}
              <ChromeSetup email={email} onVerified={() => setField('chrome_profile', 'Customer automation')} />
            </Section>
          )}

          <Section
            title="Resumes"
            defaultOpen={resumeIncomplete}
            subtitle={resumeIncomplete ? ATTENTION_FLAG : COMPLETE_FLAG}
          >
            <Field label="Upload PDF or DOCX"><input type="file" accept=".pdf,.docx" multiple onChange={upload} /></Field>
            <div className="level-filter">
              {resumes.files?.map((filename) => (
                <label key={filename} className="check">
                  <input type="radio" name="default-resume" checked={resumes.default === filename} onChange={() => chooseDefault(filename)} />
                  {filename}{resumes.default === filename ? ' (default)' : ''}
                </label>
              ))}
            </div>
          </Section>

          <Section title="Other documents">
            <p className="muted">Visa, EAD card, driver license, passport, or other papers. This is not the resume.</p>
            <div className="add-profile">
              <Field label="Type">
                <select value={docKind} onChange={(event) => setDocKind(event.target.value)}>
                  {DOCUMENT_KINDS.map(([id, label]) => (
                    <option key={id} value={id}>{label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Upload PDF or photo">
                <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" multiple onChange={uploadDocument} />
              </Field>
            </div>
            {(form.documents || []).length ? (
              <ul className="document-list">
                {(form.documents || []).map((doc) => (
                  <li key={doc.filename} className="document-row">
                    <span><strong>{doc.label || doc.kind}</strong> · {doc.filename}</span>
                    <Button variant="ghost" onClick={() => removeUploadedDocument(doc.filename)}>Remove</Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No extra documents yet.</p>
            )}
          </Section>

          <div className="customer-actions">
            <Button type="submit">Save profile</Button>
            {isAdmin ? <Button type="button" variant="danger" onClick={removeCustomer}>Delete customer</Button> : null}
          </div>
          {message ? <p className="muted">{message}</p> : null}
          {isAdmin ? <p className="muted" style={{ fontSize: 12 }}>Deleting removes this customer’s profile, resume settings, and saved answers. Other customers stay as they are.</p> : null}
        </Card>
      </form>
      <PrintableProfile title={title} email={email} form={form} resumes={resumes} />
    </>
  );
}

// Hidden on screen (see .print-profile in app.css) and shown only when the "Print PDF"
// button above triggers window.print() -- a dedicated flat report of every Core Profile
// field, instead of printing the editable accordion form as-is (collapsed sections and
// input chrome don't make a useful printout). Reuses FIELD_SECTIONS/EEO_TEXT so the
// printed fields never drift from the editable ones above.
function PrintableProfile({ title, email, form, resumes }) {
  const generatedAt = useMemo(() => new Date().toLocaleString(), []);
  return (
    <div className="print-profile">
      <h1>{title}</h1>
      <p className="print-meta">{form.email || email} &middot; Printed {generatedAt}</p>

      <PrintSection title="Personal information">
        <PrintRow label="Email" value={form.email || email} />
        {FIELD_SECTIONS[0].text.map(([key, label]) => (
          <PrintRow key={key} label={label} value={printFieldValue(form, key)} />
        ))}
      </PrintSection>

      {FIELD_SECTIONS.slice(1).map((section) => (
        <PrintSection key={section.title} title={section.title}>
          {section.text.map(([key, label]) => (
            <PrintRow key={key} label={label} value={printFieldValue(form, key)} />
          ))}
          {(section.selectKeys || []).map((key) => (
            <PrintRow key={key} label={selectHeading(key)} value={printFieldValue(form, key)} />
          ))}
        </PrintSection>
      ))}

      <PrintSection title="EEO">
        {EEO_TEXT.map(([key, label]) => (
          <PrintRow key={key} label={label} value={form[key]} />
        ))}
      </PrintSection>

      <PrintSection title="Resumes">
        {resumes.files?.length ? (
          <ul className="print-list">
            {resumes.files.map((filename) => (
              <li key={filename}>{filename}{resumes.default === filename ? ' (default)' : ''}</li>
            ))}
          </ul>
        ) : <p>No resumes uploaded.</p>}
      </PrintSection>

      <PrintSection title="Other documents">
        {(form.documents || []).length ? (
          <ul className="print-list">
            {form.documents.map((doc) => (
              <li key={doc.filename}>{doc.label || doc.kind} &mdash; {doc.filename}</li>
            ))}
          </ul>
        ) : <p>No extra documents.</p>}
      </PrintSection>
    </div>
  );
}

function printFieldValue(form, key) {
  if (PASSPORT_SELECTS[key]) {
    const value = selectValue(form[key], PASSPORT_SELECTS[key]);
    return value ? selectLabel(key, value) : '';
  }
  if (DETAIL_SELECTS[key]) return String(form[key] ?? DETAIL_SELECTS[key][0]);
  return form[key];
}

function PrintSection({ title, children }) {
  return (
    <div className="print-section">
      <h2>{title}</h2>
      <div className="print-grid">{children}</div>
    </div>
  );
}

function PrintRow({ label, value }) {
  const text = value === true ? 'Yes' : value === false ? 'No' : value;
  return (
    <div className="print-row">
      <span className="print-label">{label}</span>
      <span className="print-value">{String(text ?? '').trim() || '—'}</span>
    </div>
  );
}

function NavigateHome() {
  const navigate = useNavigate();
  useEffect(() => { navigate('/profiles', { replace: true }); }, [navigate]);
  return <p className="muted">Admins do not apply. Opening customers…</p>;
}

function parseSelect(value) {
  if (value === 'true' || value === 'false') return value === 'true';
  return value;
}

function selectValue(value, options) {
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (value == null || value === '') return '';
  const text = String(value);
  if (options.includes(text)) return text;
  if (/^(yes|true)$/i.test(text) && options.includes('Yes')) return 'Yes';
  if (/^(no|false)$/i.test(text) && options.includes('No')) return 'No';
  return text;
}

function selectLabel(key, option) {
  if (key === 'needs_sponsorship' || key === 'open_to_relocation') {
    return option === 'true' ? 'Yes' : 'No';
  }
  return option;
}

function selectHeading(key) {
  return ({
    work_eligible: 'Work eligibility',
    needs_sponsorship: 'Needs sponsorship',
    open_to_relocation: 'Open to relocation',
    over_18: 'Over 18',
    non_compete: 'Non-compete',
    currently_employed: 'Currently employed',
    preferred_work: 'Preferred work',
    w2_c2c: 'W2 or C2C',
  })[key] || key.replaceAll('_', ' ');
}

function fillableMissing(jobGaps) {
  return (jobGaps?.missing || []).filter((row) => row.kind !== 'resume');
}

function coerceProfileValue(field, value) {
  const options = PASSPORT_SELECTS[field];
  if (options?.includes('true')) {
    if (/^(yes|true)$/i.test(String(value))) return true;
    if (/^(no|false)$/i.test(String(value))) return false;
  }
  return value;
}

function normalizeAnswerLabel(label) {
  return String(label || '')
    .trim()
    .replace(/[.?!:]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function lookupProposedAnswer(answers, label) {
  const direct = answers?.[label];
  if (String(direct || '').trim()) return direct;
  const want = normalizeAnswerLabel(label);
  for (const [key, value] of Object.entries(answers || {})) {
    if (String(value || '').trim() && normalizeAnswerLabel(key) === want) return value;
  }
  return '';
}

function applyProposedAnswers(missing, answers, setForm, setJobAnswers) {
  const nextJob = {};
  const nextFields = {};
  const rows = [...(missing || [])];
  const seen = new Set(rows.map((row) => row.label));
  for (const label of Object.keys(answers || {})) {
    if (!seen.has(label) && String(answers[label] || '').trim()) {
      rows.push({ label, kind: 'answer' });
      seen.add(label);
    }
  }
  for (const row of rows) {
    const value = lookupProposedAnswer(answers, row.label);
    if (!String(value || '').trim() || row.kind === 'resume') continue;
    if (row.kind === 'profile' && row.field) nextFields[row.field] = coerceProfileValue(row.field, value);
    else nextJob[row.label] = value;
  }
  if (Object.keys(nextFields).length) {
    setForm((current) => ({ ...current, ...nextFields }));
  }
  if (Object.keys(nextJob).length) {
    setJobAnswers((current) => ({ ...current, ...nextJob }));
  }
}

function JobMissingField({ row, form, setField, jobAnswers, setJobAnswers }) {
  if (row.kind === 'resume') {
    return (
      <p className="muted">
        {row.label}: set a default resume below.
      </p>
    );
  }
  if (row.kind === 'profile' && row.field && PASSPORT_SELECTS[row.field]) {
    const options = PASSPORT_SELECTS[row.field];
    return (
      <Field label={row.label}>
        <select
          value={selectValue(form[row.field], options)}
          onChange={(event) => setField(row.field, parseSelect(event.target.value))}
        >
          <option value="">Select…</option>
          {options.map((option) => (
            <option key={option} value={option}>{selectLabel(row.field, option)}</option>
          ))}
        </select>
      </Field>
    );
  }
  if (row.kind === 'profile' && row.field) {
    return (
      <Field label={row.label}>
        <input value={form[row.field] ?? ''} onChange={(event) => setField(row.field, event.target.value)} />
      </Field>
    );
  }
  const options = row.options || [];
  if (options.length) {
    return (
      <Field label={row.label}>
        <select
          value={jobAnswers[row.label] || ''}
          onChange={(event) => setJobAnswers((current) => ({ ...current, [row.label]: event.target.value }))}
        >
          <option value="">Select…</option>
          {options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </Field>
    );
  }
  return (
    <Field label={row.label}>
      <textarea
        rows={3}
        value={jobAnswers[row.label] || ''}
        onChange={(event) => setJobAnswers((current) => ({ ...current, [row.label]: event.target.value }))}
      />
    </Field>
  );
}
